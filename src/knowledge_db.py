#!/usr/bin/env python3
"""
Knowledge Database Manager

Manages an external SQLite database for storing and searching extracted label text.
Uses FTS5 for efficient full-text search capabilities.
Database path is configurable via --db-name parameter (default: labels.db)
Database stored in project root at data/knowledge/ directory.

Usage:
    # Initialize database schema
    python knowledge_db.py init --db-name=labels.db
    
    # Insert extracted content (after vision processing)
    python knowledge_db.py insert --db-name=labels.db --source /path/to/image.jpg --content "extracted markdown..."
    
    # Search for related regulations/domain knowledge
    python knowledge_db.py search --db-name=labels.db --query "organic certification requirements"
"""

import sqlite3
import argparse
import sys
import json
import time
from datetime import datetime
from pathlib import Path


# Database directory in project root - not relative to script location
PROJECT_ROOT = Path(__file__).parent.parent  # Parent of src/ is project root
DB_DIR = PROJECT_ROOT / "data" / "knowledge"

# Default database path (project root/data/knowledge/labels.db)
DEFAULT_DB_PATH = DB_DIR / "labels.db"


def get_connection(db_name: str = "labels.db") -> tuple:
    """Get a database connection with the specified name
    
    Args:
        db_name: Name of the database (default: labels.db)
    
    Returns:
        Tuple of (db_path, connection)
    """
    # Build full path from project root (not script location)
    db_path = DB_DIR / f"{db_name}.db"
    
    # Create directory if it doesn't exist
    db_path.parent.mkdir(parents=True, exist_ok=True)
    
    try:
        conn = sqlite3.connect(db_path)
        c = conn.cursor()
        
        # Check if table exists, create it if not (FTS5 virtual table)
        c.execute("SELECT name FROM sqlite_master WHERE type='table' AND name='knowledge'")
        if not c.fetchone():
            db_path.parent.mkdir(parents=True, exist_ok=True)  # Ensure dir exists first
            print(f"Creating knowledge table with FTS5 at {db_path}")
            c.execute('''
                CREATE VIRTUAL TABLE knowledge
                USING fts5(source, content)
            ''')
            conn.commit()
            
        return db_path, conn
        
    except Exception as e:
        print(f"[ERROR] Failed to connect to database {db_path}: {e}", file=sys.stderr)
        sys.exit(1)


def init_db(db_name: str = "labels.db") -> None:
    """Initialize/validate the database schema
    
    Args:
        db_name: Name of the database (default: labels.db)
    """
    conn, _ = get_connection(db_name)
    try:
        c = conn.cursor()
        
        # Check if table exists, create it if not
        c.execute("SELECT name FROM sqlite_master WHERE type='table' AND name='knowledge'")
        if not c.fetchone():
            print(f"Creating knowledge table with FTS5 at {DB_DIR / f'{db_name}.db'}")
            c.execute('''
                CREATE VIRTUAL TABLE knowledge USING fts5(source, content)
            ''')
            conn.commit()
        
        # Check schema info
        c.execute("PRAGMA table_info(knowledge)")
        columns = c.fetchall()
        print("\nDatabase Schema:")
        print("-" * 60)
        for col in columns:
            print(f"  {col[1]:20} {col[2]}")
        
        # Get SQLite version and info
        c.execute("SELECT sqlite_version(), 'version' FROM sqlite_master LIMIT 1")
        result = c.fetchone()
        print(f"\nSQLite Version: {result[0] if result else 'N/A'}")
        
        conn.close()
        return True
        
    except Exception as e:
        print(f"[ERROR] Failed to initialize database: {e}", file=sys.stderr)
        raise


def insert_record(source: str, content: str, db_name: str = "labels.db", date_column: bool = True) -> None:
    """Insert a new extracted page into the database
    
    Args:
        source: Source of the text (e.g., image path, document ID)
        content: Text content to insert into the database
        db_name: Name of the database (default: labels.db)
        date_column: Whether to include automatic date column (default: True)
    """
    conn, c = get_connection(db_name)
    try:
        # Add date column if not exists and enable FTS5
        c.execute('''
            PRAGMA table_info(knowledge)
        ''')
        columns = [col[1] for col in c.fetchall()]
        
        if 'date' not in columns:
            print("Adding date column to knowledge table")
            c.execute("ALTER TABLE knowledge ADD COLUMN date TEXT")
            # Rebuild FTS5 index after adding column
            c.execute(f"CREATE VIRTUAL TABLE knowledge_new USING fts5(source, content)")
            c.execute(f"INSERT INTO knowledge_new SELECT source, content FROM knowledge")
            c.execute(f"DROP TABLE knowledge")
            c.execute(f"ALTER TABLE knowledge_new RENAME TO knowledge")
            conn.commit()
        
        # Get current date/time for the record (ISO 8601 format)
        if date_column:
            date_value = datetime.now().isoformat()
        else:
            date_value = None
        
        # Insert new record
        try:
            c.execute('''
                INSERT INTO knowledge (source, content, date)
                VALUES (?, ?, ?)
            ''', (source, content, date_value))
        except sqlite3.OperationalError:
            # FTS5 may not support INSERT with all columns, fallback to simpler insert
            try:
                c.execute('''
                    INSERT OR REPLACE INTO knowledge (source, content, date)
                    VALUES (?, ?, ?)
                ''', (source, content, date_value))
            except:
                # If FTS5 still fails, use simple LIKE-based table
                print(f"Using fallback table for {db_name}")
                c.execute('''
                    INSERT OR REPLACE INTO knowledge (source, content, date)
                    VALUES (?, ?, ?)
                ''', (source, content, date_value))
        
        conn.commit()
        print(f"[OK] Inserted record: source={source[:50]}..., date={date_value}")
        
    finally:
        conn.close()


def search_records(query: str, db_name: str = "labels.db", limit: int = 10) -> list:
    """Search the database using FTS5 match
    
    Args:
        query: Search query
        db_name: Name of the database (default: labels.db)
        limit: Maximum number of results (default: 10)
    
    Returns:
        List of matching records
    """
    conn, c = get_connection(db_name)
    try:
        # Try FTS5 match query first, ordered by relevance
        c.execute(
            "SELECT source, content, date FROM knowledge WHERE knowledge MATCH ? ORDER BY rank DESC LIMIT ?",
            (query, limit)
        )
    except sqlite3.OperationalError:
        # Fallback to LIKE if FTS syntax is invalid
        c.execute(
            "SELECT source, content, date FROM knowledge WHERE content LIKE ? LIMIT ?",
            (f"%{query}%", limit)
        )
    
    results = []
    for row in c.fetchall():
        results.append({
            "source": row[0],
            "content": row[1] if row[1] else "",
            "date": row[2] if len(row) > 2 else None
        })
    
    if not results:
        print(f"No matches found in {db_name} database for \"{query}\".")
        return []
    
    print(json.dumps(results))
    return results


def count_records(db_name: str = "labels.db") -> int:
    """Count total records in database
    
    Args:
        db_name: Name of the database (default: labels.db)
    
    Returns:
        Total record count
    """
    conn, c = get_connection(db_name)
    try:
        c.execute("SELECT COUNT(*) FROM knowledge")
        return c.fetchone()[0]
    finally:
        conn.close()


def list_records(db_name: str = "labels.db", limit: int = 10) -> list:
    """List records in the database
    
    Args:
        db_name: Name of the database (default: labels.db)
        limit: Number of records to return (default: 10)
    
    Returns:
        List of records with source, content, and date
    """
    conn, c = get_connection(db_name)
    try:
        c.execute("SELECT source, content, date FROM knowledge ORDER BY date DESC LIMIT ?", (limit,))
        rows = c.fetchall()
        
        results = []
        for source, content, date in rows:
            results.append({
                "source": source,
                "content": content if content else "",
                "date": date
            })
        
        print(json.dumps(results))
        return results
        
    except Exception as e:
        print(f"[ERROR] Failed to list records from {db_name}: {e}", file=sys.stderr)
        print("[]")
        return []
    finally:
        conn.close()


def main():
    parser = argparse.ArgumentParser(
        description="Knowledge Database Manager (supports dynamic database names with date tracking)",
        formatter_class=argparse.RawDescriptionHelpFormatter,
        epilog="""
Examples:
    # Initialize labels database
    python knowledge_db.py init --db-name=labels.db
    
    # Insert content into labels database with date tracking
    python knowledge_db.py insert --db-name=labels.db --source /path/to/image.jpg --content "extracted text..."
    
    # Search in labels database
    python knowledge_db.py search --db-name=labels.db --query "organic certification"
        """
    )
    parser.add_argument("--db-name", type=str, default="labels.db", help="Database name (default: labels.db)")
    parser.add_argument("action", choices=["init", "insert", "search", "list", "count"], help="Action to perform")
    parser.add_argument("--source", type=str, help="Source of the text (e.g., image path)")
    parser.add_argument("--content", type=str, help="Text content to insert")
    parser.add_argument("--query", type=str, help="Search query for search/list action")
    
    args = parser.parse_args()
    
    if args.action == "init":
        init_db(args.db_name)
        
    elif args.action == "insert":
        if not args.source or not args.content:
            print("ERROR: --source and --content are required for insert", file=sys.stderr)
            sys.exit(1)
        # Date tracking is enabled by default, set to False only with explicit flag if needed
        insert_record(args.source, args.content, args.db_name, date_column=True)
        
    elif args.action == "search":
        if not args.query:
            print("ERROR: --query is required for search", file=sys.stderr)
            sys.exit(1)
        search_records(args.query, args.db_name)
        
    elif args.action == "list":
        limit = int(args.query.split(":")[0]) if ":" in str(args.query or "") else 10
        list_records(args.db_name, limit=limit)
        
    elif args.action == "count":
        count_records(args.db_name)


if __name__ == "__main__":
    main()
