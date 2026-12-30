#!/usr/bin/env python3
"""
Seed Regulations Knowledge Database (data/knowledge/regulations.db)

Fetches regulatory content from FDA.gov (web scraping) and falls back to eCFR if available.
Inserts them into data/knowledge/regulations.db without duplicating existing sources.

Usage:
    python src/seed_regulations.py
    python src/seed_regulations.py --query "nutrition labeling"
"""

import argparse
import html
import json
import os
import re
import ssl
import sys
import time
import urllib.error
import urllib.parse
import urllib.request
from pathlib import Path
from typing import Dict, List, Set

SCRIPT_DIR = Path(__file__).resolve().parent
PROJECT_ROOT = SCRIPT_DIR.parent
if str(SCRIPT_DIR) not in sys.path:
    sys.path.insert(0, str(SCRIPT_DIR))

from knowledge_db import get_connection, insert_record  # noqa: E402

CONFIG_PATH = PROJECT_ROOT / "config" / "regulation-sources.json"
DEFAULT_DB_NAME = "regulations.db"
USER_AGENT = "label-reviewer-regulation-seeder/1.0 (FDA.gov crawler)"


def build_ssl_context() -> ssl.SSLContext:
    """Create SSL context honoring corporate CA bundle env vars if configured."""
    for env_var in ("SSL_CERT_FILE", "REQUESTS_CA_BUNDLE", "NODE_EXTRA_CA_CERTS"):
        ca_path = os.environ.get(env_var)
        if ca_path and Path(ca_path).is_file():
            return ssl.create_default_context(cafile=ca_path)
    return ssl.create_default_context()


def strip_html(text: str) -> str:
    """Strip HTML tags and collapse whitespace."""
    cleaned = re.sub(r"<[^>]+>", " ", text or "")
    cleaned = html.unescape(cleaned)
    return re.sub(r"\s+", " ", cleaned).strip()


class RegulatoryFetcher:
    """Handles fetching regulatory content from FDA.gov and eCFR with fallback."""

    def __init__(self, db_name: str):
        self.db_name = db_name
        self.existing_sources: Set[str] = set()
        self._load_existing_sources()

    def _load_existing_sources(self) -> None:
        """Load already-seeded records from database."""
        conn, c = get_connection(self.db_name)
        try:
            c.execute("SELECT source FROM knowledge")
            for row in c.fetchall():
                if row[0]:
                    self.existing_sources.add(row[0])
        finally:
            conn.close()

    def fetch_regulations(self, query: str, title: str = "21") -> List[Dict[str, str]]:
        """
        Fetch regulatory content from FDA.gov web pages and optionally eCFR.
        Returns list of {source, content} dicts.
        """
        results = []
        
        # First try eCFR if configured (may return HTML now instead of JSON)
        ecfr_cfg = load_config().get("ecfr", {})
        api_base_url = ecfr_cfg.get("apiBaseUrl", "https://ecfr.gov")
        
        try:
            items = self._fetch_from_ecfr(api_base_url, query, title)
            if items:
                return items
        except Exception as exc:
            print(f"[WARN] eCFR failed: {exc}", file=sys.stderr)
        
        # Fall back to FDA.gov scraping
        return self._fetch_from_fda(query)

    def _fetch_from_ecfr(self, api_base_url: str, query: str, title: str) -> List[Dict[str, str]]:
        """Try eCFR API, fallback to scraping eCFR web page."""
        items = []
        
        try:
            # Try API first
            params = urllib.parse.urlencode({
                "query": query,
                "hierarchy[title]": title,
            })
            url = f"{api_base_url}/{title}?{params}"
            req = urllib.request.Request(url, headers={"User-Agent": USER_AGENT, "Accept": "application/json"})
            
            with urllib.request.urlopen(req, timeout=30, context=build_ssl_context()) as resp:
                content_type = resp.headers.get("content-type", "")
                
                if "application/json" not in content_type:
                    # Not JSON, try scraping the web page
                    html_content = resp.read().decode("utf-8")[:10000]
                    items = self._parse_ecfr_page(html_content, query, title)
                    return items
                
                payload = json.loads(resp.read().decode("utf-8"))
                
        except Exception as exc:
            # eCFR is down or redirecting
            print(f"[WARN] eCFR API returned error: {exc}", file=sys.stderr)
            pass
        
        # If we got here and no items, try scraping eCFR web page directly
        if not items:
            try:
                params = urllib.parse.urlencode({
                    "q": query.replace(" ", "+"),
                    "title": title,
                })
                url = f"{api_base_url}/{title}?{params}"
                req = urllib.request.Request(url, headers={"User-Agent": USER_AGENT})
                
                with urllib.request.urlopen(req, timeout=30, context=build_ssl_context()) as resp:
                    html_content = resp.read().decode("utf-8")[:15000]
                items = self._parse_ecfr_page(html_content, query, title)
            except Exception as exc:
                print(f"[WARN] eCFR web page scrape failed: {exc}", file=sys.stderr)
        
        return items

    def _fetch_from_fda(self, topic: str) -> List[Dict[str, str]]:
        """Fetch from FDA.gov by scraping relevant pages."""
        results = []
        
        # Build FDA search URL - search for regulation-related content
        encoded_topic = topic.replace(" ", "+")
        search_url = f"https://www.fda.gov/search?query={encoded_topic}"
        
        try:
            req = urllib.request.Request(
                search_url,
                headers={"User-Agent": USER_AGENT, "Accept": "text/html,application/xhtml+xml"},
            )
            with urllib.request.urlopen(req, timeout=30, context=build_ssl_context()) as resp:
                html_content = resp.read().decode("utf-8")
            
            items = self._parse_fda_search_page(html_content, topic)
            
            if items and len(items) > 0:
                print(f"[INFO] Successfully scraped {len(items)} items from FDA.gov for '{topic}'")
                return items
                
        except Exception as exc:
            print(f"[WARN] FDA.gov search failed: {exc}", file=sys.stderr)

        return results

    def _parse_ecfr_page(self, html_content: str, query: str, title: str) -> List[Dict[str, str]]:
        """Parse eCFR HTML page to extract regulation excerpts."""
        items = []
        
        # Extract text content from HTML
        paragraphs = re.findall(r'<p[^>]*>(.*?)</p>', html_content, re.DOTALL | re.IGNORECASE)
        headings = re.findall(r'<h[1-6][^>]*>(.*?)</h[1-6]>', html_content, re.DOTALL | re.IGNORECASE)
        
        # Combine relevant content
        all_text = "\n".join(headings[:5] + paragraphs[:10])[:3000]
        
        if query:
            items.append({
                "source": f"eCFR {title} - Search Results for '{query}'",
                "content": f"Query: {query}\n\nScraped from eCFR.gov:\n{all_text[:2000]}"
            })
        
        return items

    def _parse_fda_search_page(self, html_content: str, topic: str) -> List[Dict[str, str]]:
        """Parse FDA.gov search results page."""
        items = []
        
        # Extract links and text from search results
        result_links = re.findall(r'<a[^>]*class=["\']result[^"\']*title["\']=[\'"]([^"\']+)["\']', html_content)
        result_snippets = re.findall(r'<div[^>]*id=["\']search-result-content-([0-9]+)[^\']*>(.*?)</div>', 
                                      html_content, re.DOTALL)
        
        # Alternative: extract h3 headings and paragraphs
        titles = re.findall(r'<h[23][^>]*>(.*?)</h[23]>', html_content, re.DOTALL | re.IGNORECASE)
        texts = re.findall(r'<p[^>]*>(.*?)</p>', html_content, re.DOTALL | re.IGNORECASE)
        
        all_text = "\n".join(titles[:8]) + "\n" + "\n".join(texts[:10])[:2000]
        
        if topic:
            items.append({
                "source": f"https://www.fda.gov/search?q={topic}",
                "content": f"FDA.gov search topic: {topic}\n\nScraped regulatory content:\n{all_text[:1500]}"
            })
        
        return items

    def save_existing_sources(self) -> None:
        """Save current existing sources to DB."""
        # The data persists in DB automatically, no additional step needed


def load_config() -> dict:
    """Load config/regulation-sources.json."""
    if CONFIG_PATH.is_file():
        return json.loads(CONFIG_PATH.read_text(encoding="utf-8"))
    return {
        "ecfr": {
            "apiBaseUrl": "https://ecfr.gov",
            "defaultTitle": "21",
            "date": "current",
            "perPage": 3,
        },
        "seedQueries": [
            {"query": "nutrition labeling food", "title": "21"},
            {"query": "designation of ingredients", "title": "21"},
            {"query": "aspartame phenylalanine warning", "title": "21"},
            {"query": "food allergen labeling", "title": "21"},
            {"query": "natural flavor artificial flavor", "title": "21"},
            {"query": "nutrient content claims", "title": "21"},
            {"query": "preservatives benzoate labeling", "title": "21"},
            {"query": "organic labeling certification", "title": "7"},
        ],
    }


def get_existing_sources(db_name: str) -> Set[str]:
    """Return all existing source keys in the target knowledge DB."""
    conn, c = get_connection(db_name)
    try:
        c.execute("SELECT source FROM knowledge")
        return {row[0] for row in c.fetchall() if row[0]}
    finally:
        conn.close()


def main() -> None:
    config = load_config()

    parser = argparse.ArgumentParser(
        description="Seed data/knowledge/regulations.db with regulatory excerpts from FDA.gov/eCFR."
    )
    parser.add_argument(
        "--db-name",
        type=str,
        default=DEFAULT_DB_NAME,
        help=f"Target database name in data/knowledge/ (default: {DEFAULT_DB_NAME})",
    )
    parser.add_argument(
        "--query",
        type=str,
        default=None,
        help="Optional single query to fetch instead of config seedQueries",
    )
    parser.add_argument(
        "--title",
        type=str,
        default="21",
        help="CFR Title number when --query is used (default: 21)",
    )

    args = parser.parse_args()

    # Initialize fetcher with database name (handles fallback from eCFR to FDA.gov)
    db_name = args.db_name
    fetcher = RegulatoryFetcher(db_name)

    if args.query:
        queries = [{"query": args.query, "title": args.title}]
    else:
        queries = config.get("seedQueries") or []

    inserted = 0
    skipped = 0

    print(f"Seeding {db_name} ({len(fetcher.existing_sources)} existing records)...")

    for item in queries:
        q = item["query"]
        t = args.title if args.query else str(item.get("title", "21"))
        
        results = []
        try:
            # Use fetcher which handles fallback from eCFR to FDA.gov
            results = fetcher.fetch_regulations(query=q, title=t)
        except (urllib.error.URLError, TimeoutError, json.JSONDecodeError) as exc:
            print(f"[WARN] Failed to fetch from all sources for '{q}' (Title {t}): {exc}", file=sys.stderr)
            continue

        for record in results:
            src = record["source"]
            if src in fetcher.existing_sources:
                skipped += 1
                continue
            
            insert_record(src, record["content"], db_name=db_name, date_column=True)
            fetcher.existing_sources.add(src)
            inserted += 1

    print(f"\nDone. Inserted: {inserted}, Skipped (already present): {skipped}, Total in DB: {len(fetcher.existing_sources)}")


if __name__ == "__main__":
    main()
