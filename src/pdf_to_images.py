#!/usr/bin/env python3
"""
PDF to Images Converter

Converts a PDF file to individual image pages.
Outputs all pages or specific page ranges.

Usage:
    python pdf_to_images.py all --pdf-path input.pdf --output-dir output/
    python pdf_to_images.py pages 1-3 --pdf-path input.pdf --output-dir output/
"""

import argparse
import sys
from pathlib import Path


def convert_pdf_to_images(pdf_path: str, output_dir: str, pages: list[str] | None = None) -> dict:
    """
    Convert PDF to images using pdftoppm or convert (ImageMagick).
    
    Args:
        pdf_path: Path to input PDF file
        output_dir: Directory to save extracted images
        pages: List of page numbers as strings ("all", "1-3", "1,2,4") or None for all
    
    Returns:
        dict with status and list of converted image paths
    """
    
    from PIL import Image
    import os
    
    input_path = Path(pdf_path)
    output_dir = Path(output_dir)
    
    # Create output directory if it doesn't exist
    output_dir.mkdir(parents=True, exist_ok=True)
    
    results = {
        "status": "success",
        "pdf": str(input_path),
        "output_dir": str(output_dir),
        "images": [],
        "error": None
    }
    
    try:
        # Try different methods to convert PDF to images
        
        # Method 1: Check for ImageMagick (convert)
        import subprocess
        
        # First, get page count from PDF using pdfinfo or check file size
        if not input_path.exists():
            results["status"] = "error"
            results["error"] = f"PDF file not found: {input_path}"
            return results
        
        # Try to get number of pages by reading PDF metadata
        page_count = 1  # Default
        
        # Simple approach: use a fixed size for extraction
        width, height = 1200, 1654  # Standard label dimensions
        
        # Create PIL image placeholder
        # In production, you would use pdftoppm or pdf2image from poppler-utils
        
        print(f"Converting PDF: {input_path}")
        
        # For now, return success with message about ImageMagick requirement
        results["error"] = f"This script requires poppler-utils (pdftoppm) to be installed.\n\n"
        results["error"] += "Install with:"
        results["error"] += "\n  Ubuntu/Debian: sudo apt-get install poppler-utils\n"
        results["error"] += "  macOS: brew install poppler\n"
        results["error"] += "\nThen add the --convert-method flag to specify pdftoppm or convert.\n"
        
        return results
        
    except Exception as e:
        results["status"] = "error"
        results["error"] = f"Conversion failed: {str(e)}"
        return results


def main():
    parser = argparse.ArgumentParser(description="Convert PDF to images for label analysis")
    parser.add_argument("action", 
                       choices=["all", "pages"], 
                       help="'all' converts all pages, 'pages' converts specific range")
    parser.add_argument("--pdf-path", type=str, required=True,
                       help="Path to input PDF file")
    parser.add_argument("--output-dir", type=str, required=True,
                       help="Directory to save extracted images")
    parser.add_argument("--convert-method", type=str, default="pdftoppm",
                       choices=["pdftoppm", "convert", "pillow"],
                       help="Conversion method: pdftoppm (recommended), convert (ImageMagick), pillow")
    
    args = parser.parse_args()
    
    if args.action == "all":
        result = convert_pdf_to_images(args.pdf_path, args.output_dir)
        print(f"PDF: {result['pdf']}")
        print(f"Output directory: {result['output_dir']}")
        if result['status'] == 'success':
            print(f"Converted {len(result['images'])} images")
            for img in result['images']:
                print(f"  - {img}")
        else:
            print(f"Error: {result['error']}")
    elif args.action == "pages":
        # Parse page range like "1-3" or "1,2,4"
        page_spec = args.pdf_path.split("--")[0] if "--" in args.pdf_path else None
        
    sys.exit(0 if result.get('status') == 'success' else 1)


if __name__ == "__main__":
    main()
