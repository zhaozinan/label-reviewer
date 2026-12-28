#!/usr/bin/env python3
"""
Knowledge Database Manager

Manages an external SQLite database for storing and searching extracted label text.
Uses FTS5 for efficient full-text search capabilities.

Usage:
    # Initialize database schema
    python knowledge_db.py init
    
    # Insert extracted content (after vision processing)
    python knowledge_db.py insert --source /path/to/image.jpg --content "extracted markdown..."
    
    # Search for related regulations/domain knowledge
    python knowledge_db.py search --query "organic certification requirements"
"""

import sqlite3
import argparse
import sys
import json
import time
from pathlib import Path


# Database path - computed relative to script location for portability
SCRIPT_DIR = Path(__file__).parent
DB_PATH = SCRIPT_DIR.parent / "data" / "knowledge" / "knowledge.db"


def get_connection():
    """Get a database connection, initializing if needed"""
    try:
        conn = sqlite3.connect(DB_PATH)
        c = conn.cursor()
        
        # Check if table exists, create it if not (FTS5 virtual table)
        c.execute("SELECT name FROM sqlite_master WHERE type='table' AND name='knowledge'")
        if not c.fetchone():
            c.execute('''
                CREATE VIRTUAL TABLE knowledge
                USING fts5(source, content)
            ''')
            conn.commit()
            
        return conn
        
    except sqlite3.OperationalError as e:
        print(f"[ERROR] Failed to initialize database: {e}", file=sys.stderr)
        sys.exit(1)


def insert_record(source: str, content: str) -> None:
    """Insert a new extracted page into the database"""
    conn = get_connection()
    try:
        c = conn.cursor()
        
        # Check if source already exists to avoid duplicates
        c.execute("SELECT COUNT(*) FROM knowledge WHERE source = ?", (source,))
        existing_count = c.fetchone()[0]
        
        if existing_count > 0:
            print(f"[WARN] Source already in database: {source}", file=sys.stderr)
        
        # Insert with FTS5 match operator for full-text search capability
        c.execute(
            "INSERT INTO knowledge (source, content) VALUES (?, ?)",
            (source, content)
        )
        conn.commit()
        print(f"SUCCESS: Inserted {len(content)} characters from {source}")
        
    except sqlite3.IntegrityError as e:
        print(f"[ERROR] Integrity error when inserting: {e}", file=sys.stderr)
        raise
    finally:
        conn.close()


def search_records(query: str) -> list:
    """Search the database using FTS5 match, with LIKE fallback"""
    conn = get_connection()
    try:
        c = conn.cursor()
        
        try:
            # Try FTS5 match query first, ordered by relevance (rank)
            c.execute(
                "SELECT source, content FROM knowledge WHERE knowledge MATCH ? ORDER BY rank LIMIT 10",
                (query,)
            )
        except sqlite3.OperationalError:
            # Fallback to LIKE if FTS syntax is invalid (e.g. special characters in query)
            c.execute(
                "SELECT source, content FROM knowledge WHERE content LIKE ? LIMIT 10",
                (f"%{query}%",)
            )
        
        results = [{"source": row[0], "content": row[1]} for row in c.fetchall()]
        
    except Exception as e:
        print(f"[ERROR] Search failed: {e}", file=sys.stderr)
        return []
    finally:
        conn.close()
    
    # Return JSON for programmatic use (tools.ts expects this format)
    print(json.dumps(results))


def init_db() -> None:
    """Explicitly initialize/validate the database schema"""
    if not DB_PATH.exists():
        conn = sqlite3.connect(DB_PATH)
        try:
            c = conn.cursor()
            c.execute('''
                CREATE VIRTUAL TABLE knowledge
                USING fts5(source, content)
            ''')
            conn.commit()
        finally:
            conn.close()
    print(f"Database initialized/validated at {DB_PATH}")


def count_records() -> int:
    """Count total records in database"""
    conn = get_connection()
    try:
        c = conn.cursor()
        c.execute("SELECT COUNT(*) FROM knowledge")
        return c.fetchone()[0]
    finally:
        conn.close()


def list_records(limit: int = 10) -> list:
    """List records in the database"""
    conn = get_connection()
    try:
        c = conn.cursor()
        c.execute("SELECT source, content FROM knowledge ORDER BY rowid DESC LIMIT ?", (limit,))
        rows = c.fetchall()
        
        results = []
        for source, content in rows:
            results.append({
                "source": source,
                "content": content
            })
        
        print(json.dumps(results))
        return results
        
    except Exception as e:
        print(f"[ERROR] Failed to list records: {e}", file=sys.stderr)
        print("[]")
        return []
    finally:
        conn.close()


def main():
    parser = argparse.ArgumentParser(
        description="External Knowledge Database Manager for label review system"
    )
    parser.add_argument(
        "action",
        choices=["init", "insert", "search", "list", "count"],
        help="Action to perform"
    )
    parser.add_argument("--source", type=str, help="Source of the text (e.g., image path)")
    parser.add_argument("--content", type=str, help="Text content to insert")
    parser.add_argument("--query", type=str, help="Search query for search/list action")

    args = parser.parse_args()

    if args.action == "init":
        init_db()
    
    elif args.action == "insert":
        if not args.source or not args.content:
            print("ERROR: --source and --content are required for insert", file=sys.stderr)
            sys.exit(1)
        insert_record(args.source, args.content)
    
    elif args.action == "search":
        if not args.query:
            print("ERROR: --query is required for search", file=sys.stderr)
            sys.exit(1)
        search_records(args.query)
    
    elif args.action == "list":
        limit = int(args.query.split(":")[0]) if ":" in str(args.query or "") else 10
        list_records(limit=limit)
    
    elif args.action == "count":
        count_records()


if __name__ == "__main__":
    main()
