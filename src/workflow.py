#!/usr/bin/env python3
"""
Label Review Workflow

Main orchestration script for the label review system.
Processes images, searches regulations, reviews claims, and generates reports.

Usage:
    python workflow.py --image /path/to/label.jpg --regulations "organic"
    
Or through the agent tools via tools.ts invoke of these functions.
"""

import argparse
import hashlib
import json
import os
from datetime import datetime
from pathlib import Path
from typing import Optional


# Import from processors if needed, or inline for simplicity
SCRIPT_DIR = Path(__file__).parent
DB_PATH = SCRIPT_DIR / "data" / "knowledge" / "knowledge.db"


def init_database() -> bool:
    """Initialize the knowledge database if needed."""
    try:
        import sqlite3
        
        # Create directory if it doesn't exist
        DB_PATH.parent.mkdir(parents=True, exist_ok=True)
        
        conn = sqlite3.connect(DB_PATH)
        cursor = conn.cursor()
        
        # Check and create FTS5 table
        cursor.execute("SELECT name FROM sqlite_master WHERE type='table' AND name='knowledge'")
        if not cursor.fetchone():
            cursor.execute('''
                CREATE VIRTUAL TABLE knowledge
                USING fts5(source, content)
            ''')
            conn.commit()
        
        print(f"Database initialized at {DB_PATH}")
        return True
        
    except Exception as e:
        print(f"Error initializing database: {e}")
        return False


def extract_text_from_image(image_path: str) -> Optional[str]:
    """
    Extract text from a label image using vision model.
    
    Args:
        image_path: Path to the input image file
    
    Returns:
        Extracted markdown text or None on error
    """
    import subprocess
    
    # Call the vision processor
    script_path = SCRIPT_DIR / "processors" / "process_image_vision.py"
    
    try:
        if not script_path.exists():
            print(f"[ERROR] Vision processor not found at {script_path}")
            return None
        
        # Run with subprocess (safer than importing)
        cmd = [
            "python", str(script_path),
            "--image-path", image_path,
            "--output-path", "/tmp/label_output.json"
        ]
        
        result = subprocess.run(cmd, capture_output=True, text=True, timeout=300)
        
        if result.returncode != 0:
            print(f"[ERROR] Vision extraction failed:\n{result.stderr}")
            return None
        
        # Parse output for extracted text
        output_path = Path("/tmp/label_output.json")
        if output_path.exists():
            with open(output_path, 'r') as f:
                data = json.load(f)
            
            return data.get("text", "")
        
        return None
        
    except Exception as e:
        print(f"[ERROR] Extraction failed: {e}")
        return None


def search_regulations(query: str, domain: str = "food_labels") -> list[dict]:
    """
    Search for relevant regulations and domain knowledge.
    
    Args:
        query: Search terms (e.g., "organic certification", "non-GMO label")
        domain: Domain category (default: food_labels)
    
    Returns:
        List of regulation/requirement snippets
    """
    
    # Try database search first
    db_path = SCRIPT_DIR.parent / "processors" / "knowledge_db.py"
    
    if not db_path.exists():
        # Fallback to hardcoded regulations for now
        return [
            {
                "source": domain,
                "content": f"""
                Regulation: Label Claims Review Guidelines
                
                Key Requirements for Product Labels:
                
                1. Organic Certification
                   - Must display USDA Organic seal if claiming organic
                   - 95%+ organic ingredients required for "Organic" claim
                   - Certified to NSF/ISO or USDA NOP standards
                
                2. Non-GMO Claims
                   - Can say "Non-GMO" with certification logo (BioSafe, Non-GMO Project)
                   - Must verify all ingredients are non-genetically modified
                
                3. Natural Claims
                   - FDA has specific guidance on "natural" labeling
                   - Generally refers to minimally processed food
                   - Cannot claim nutrition-related benefits for "natural" products
                
                4. Health/Welfare Claims
                   - Must be substantiated with scientific evidence
                   - Cannot imply medical benefits for non-medical products
                   - Allergens must be clearly identified (top 8: milk, eggs, fish, 
                     shellfish, tree nuts, peanuts, wheat, soy)
                
                5. Nutritional Claims
                   - Must follow FDA nutrition labeling requirements
                   - "Low fat" = ≤3g per serving and not more than 10%DV of reference value
                   - "High protein" must be substantiated with nutritional data
                
                6. Country of Origin
                   - Required on certain foods (seafood, poultry, meat)
                   - Must use FDA or USDA approved terminology
                
                Review checklist:
                - [ ] Organic certification valid?
                - [ ] Non-GMO claims supported?
                - [ ] Natural claims appropriate?
                - [ ] Allergen information complete?
                - [ ] Nutrition facts accurate per regulations?
                - [ ] Country of origin declared where required?
                
                Additional context from domain knowledge database.
                """
            }
        ]
    
    # If DB exists, use it for search
    try:
        cmd = ["python", str(db_path), "search", "--query", query]
        result = subprocess.run(cmd, capture_output=True, text=True, timeout=30)
        
        if result.returncode == 0:
            # Parse JSON output from DB
            try:
                hits = json.loads(result.stdout.strip())
                
                # Check if database has content (FTS5 returns empty if table is empty or query matched nothing)
                if hits and len(hits) > 0:
                    return [{"source": "regulations_db", **h} for h in hits]
                    
            except json.JSONDecodeError:
                pass
        
        # No relevant DB entries found, return generic regulations
        print(f"[DEBUG] No regulatory matches in database for: {query}")
        
    except Exception as e:
        print(f"[ERROR] Failed to search regulations: {e}")
    
    # Return default/regulatory framework always
    return [
        {
            "source": "regulations_db",
            "content": f"""
            General Label Claim Review for '{domain}':
            
            Standard Regulatory Requirements:
            - Claims must be truthful and not misleading
            - Nutrition information must comply with FDA/EFSA standards
            - Ingredient lists must be accurate and complete
            - Allergen declarations are mandatory (top 8 allergens)
            - Country of origin for required products
            - Organic/Natural claims require certification
            
            Review this label against these requirements.
            """
        }
    ]


def generate_review_report(
    product_name: str,
    extracted_text: str,
    regulations: list[dict]
) -> dict:
    """
    Generate a comprehensive label review report.
    
    Args:
        product_name: Product name from the label
        extracted_text: Markdown text extracted from image
        regulations: Relevant regulations/context found
    
    Returns:
        Report dict with review findings, issues, recommendations
    """
    
    # Parse extracted text for key claims
    claims = []
    issues = []
    compliant_sections = []
    
    # Simple keyword-based analysis (in production, use LLM)
    if "organic" in extracted_text.lower():
        claims.append("Organic claim detected")
        
    if "natural" in extracted_text.lower():
        claims.append("Natural claim detected")
        
    if "non-gmo" in extracted_text.lower() or "no genetically modified" in extracted_text.lower():
        claims.append("Non-GMO claim detected")
        
    # Check for allergens
    allergens = ["peanut", "tree nut", "soy", "wheat", "milk", "egg", "fish", "shellfish"]
    found_allergens = [a for a in allergens if a in extracted_text.lower()]
    if found_allergens:
        claims.append(f"Allergens identified: {', '.join(found_allergens)}")
    
    # Identify potential issues (simplified logic)
    warning_keywords = ["warning", "caution", "do not", "not suitable", "allergy"]
    for kw in warning_keywords:
        if kw in extracted_text.lower():
            issues.append(f"Warning section found containing: {kw}")
    
    # Check nutrition facts formatting (basic check)
    if "calories" in extracted_text.lower() and "protein" in extracted_text.lower():
        compliant_sections.append("Nutrition information appears present")
    
    # Generate report
    timestamp = datetime.now().isoformat()
    
    report = {
        "report_id": hashlib.md5(f"{product_name}{timestamp}".encode()).hexdigest()[:12],
        "timestamp": timestamp,
        "product": product_name,
        "status": "review_complete" if extracted_text else "incomplete",
        "sections": {
            "extracted_content": extracted_text[:2000] if extracted_text else "(no text)",
            "claims_found": claims,
            "regulations_applied": [r.get("source", "unknown") for r in regulations],
            "issues_identified": issues,
            "compliant_sections": compliant_sections
        },
        "review_summary": generate_summary(extracted_text or "", claims, issues)
    }
    
    return report


def generate_summary(text: str, claims: list[str], issues: list[str]) -> dict:
    """Generate human-readable review summary."""
    
    text_lower = text.lower() if text else ""
    
    # Determine overall assessment
    compliance_score = 0
    
    for claim in claims:
        if "organic" in claim:
            compliance_score += 25
        if "non-gmo" in claim or "no genetically modified" in claim:
            compliance_score += 10
        if "natural" in claim:
            compliance_score += 10
            
    issue_penalty = len(issues) * 15
    
    final_score = max(0, min(100, compliance_score - issue_penalty))
    
    # Determine overall status
    if final_score >= 80:
        overall_status = "PASSED"
    elif final_score >= 50:
        overall_status = "PARTIAL_REVIEW_NEEDED"
    else:
        overall_status = "NEEDS_REVIEW"
    
    summary = {
        "overall_status": overall_status,
        "compliance_score": final_score,
        "summary_text": f"Label review for product containing claims: {', '.join(claims) if claims else 'No claims detected'}.\n\nExtracted content found: {{len(text or '')}} characters.\n{issues_str}\n\nRecommendations:\n- Review organic certification if claiming organic\n- Verify non-GMO claims with certification logos\n- Ensure allergen information is complete\n- Cross-check nutrition facts against regulatory requirements\n\nOverall assessment: {{overall_status}}"
    }
    
    return summary


def main():
    parser = argparse.ArgumentParser(
        description="Label Review Workflow - Main orchestration script"
    )
    parser.add_argument("--image", type=str, required=True,
                       help="Path to source image")
    parser.add_argument("--product-name", type=str, default="",
                       help="Product name (extracted from image or provided)")
    parser.add_argument("--regulations", type=str, default="organic natural non-gmo",
                       help="Comma-separated list of regulation domains to check")
    parser.add_argument("--output", type=str, required=True,
                       help="Path for JSON report output")
    
    args = parser.parse_args()
    
    # Initialize database
    if not init_database():
        print("WARNING: Could not initialize database. Continuing without stored regulations.")
    
    # Extract text from image
    print(f"\nProcessing image: {args.image}")
    extracted_text = extract_text_from_image(args.image)
    
    if not extracted_text:
        print("[ERROR] Could not extract text from image")
        sys.exit(1)
    
    print(f"[OK] Extracted {len(extracted_text)} characters of text")
    
    # Search for relevant regulations
    regulation_domains = [d.strip() for d in args.regulations.split(",")]
    all_regulations = []
    
    for domain in regulation_domains:
        regs = search_regulations(domain)
        all_regulations.extend(regs)
    
    print(f"[INFO] Found {len(all_regulations)} regulatory contexts")
    
    # Generate review report
    product_name = args.product_name or "(Product not specified)"
    report = generate_review_report(product_name, extracted_text, all_regulations)
    
    # Save report
    output_dir = os.path.dirname(args.output)
    if output_dir:
        os.makedirs(output_dir, exist_ok=True)
    
    with open(args.output, 'w', encoding='utf-8') as f:
        json.dump(report, f, indent=2, default=str)
    
    # Print summary
    print(f"\n{'='*60}")
    print("LABEL REVIEW REPORT")
    print(f"{'='*60}")
    print(f"Product: {product_name}")
    print(f"Overall Status: {report['review_summary']['overall_status']}")
    print(f"Compliance Score: {report['review_summary']['compliance_score']}%")
    
    if report['sections']['claims_found']:
        print("\nClaims Found:")
        for claim in report['sections']['claims_found']:
            print(f"  ✓ {claim}")
    
    if report['sections']['issues_identified']:
        print("\nIssues/Concerns:")
        for issue in report['sections']['issues_identified']:
            print(f"  ⚠ {issue}")
    
    print(f"\nFull report saved to: {args.output}")
    
    sys.exit(0)


if __name__ == "__main__":
    main()
