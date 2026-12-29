#!/usr/bin/env python3
import os
"""
Image Vision Processor - Extract text from product label images using Ollama vision model

Usage:
    python process_image_vision.py --image-path /path/to/image.jpg [--model qwen3.5:9b] [--api-url http://localhost:11434]
"""

import argparse
import base64
import json
import urllib.parse
import urllib.request
import sys
from datetime import datetime
from pathlib import Path
from typing import Optional, Tuple

try:
    from PIL import Image
except ImportError:
    print("Installing Pillow...")
    os.system(f"{sys.executable} -m pip install Pillow")
    from PIL import Image


def extract_image_as_base64(image_path: str) -> Tuple[bool, str, str]:
    """Extract image as base64 and return success flag with data."""
    try:
        from PIL import Image
        
        with Image.open(image_path) as img:
            if img.mode not in ('RGB', 'L'):
                img = img.convert('RGB')
            
            with open(image_path, "rb") as f:
                image_bytes = f.read()
        
        base64_image = base64.b64encode(image_bytes).decode("utf-8")
        return True, base64_image, image_path
        
    except Exception as e:
        print(f"[ERROR] Failed to encode image from {image_path}: {e}", file=sys.stderr)
        return False, "", image_path


def call_ollama_vision(image_base64: str, prompt: str, model: str = "qwen3.5:9b", api_url: str = None) -> Optional[str]:
    """Call Ollama API to extract text from image using urllib (more reliable)."""
    
    if not api_url:
        ollama_base = os.environ.get("OLLAMA_BASE_URL", "http://localhost:11434") # lurllib.requrest.Request is Ollama's native endpoint, /v1 will return 404
        model = os.environ.get("OLLAMA_MODEL", model)
        api_url = ollama_base
    
    # Prepare payload
    payload = json.dumps({
        "model": model,
        "prompt": prompt,
        "images": [image_base64] if image_base64 else None,
        "stream": False
    })
    
    try:
        req = urllib.request.Request(
            api_url + "/api/generate", 
            data=payload.encode('utf-8'), 
            headers={'Content-Type': 'application/json'},
            method='POST'
        )
        
        response = urllib.request.urlopen(req, timeout=180)
        result = json.loads(response.read().decode('utf-8'))
        return result.get("response", "")
            
    except Exception as e:
        print(f"[ERROR] Failed to call Ollama API: {e}", file=sys.stderr)
        return None


def create_vision_prompt() -> str:
    """Create the system prompt for image analysis."""
    return """Extract all text and content from this product label image.

Format the output as structured markdown with these sections:
- Product Name (brand, product type)
- Key Claims or features on label  
- Ingredients List (if readable)
- Nutrition Facts (calories, macros if visible)
- Usage Instructions (how to use/apply)
- Warnings, Precautions, or Safety Information
- Certifications/Logos (e.g., USDA Organic, Non-GMO Project, Vegan)
- Barcode/SKU (if readable)
- Any other important product information

Output ONLY the extracted content in markdown format. Preserve line breaks and formatting where meaningful. Do not add extra commentary."""


def process_image(image_path: str, output_path: str = "/tmp/label_output.json", model: str = None) -> bool:
    """Process an image and save results to JSON file."""
    
    success, base64_data, _ = extract_image_as_base64(image_path)
    
    if not success:
        print(f"[ERROR] Could not extract image from {image_path}", file=sys.stderr)
        return False
    
    prompt = create_vision_prompt()
    
    # Call Ollama vision model with passed model
    extracted_text = call_ollama_vision(base64_data, prompt, model)
    
    if not extracted_text:
        print(f"[ERROR] Could not extract text from image", file=sys.stderr)
        return False
    
    # Create output JSON with metadata - use passed model or default from env
    model_used = model if model else os.environ.get("OLLAMA_MODEL", "qwen3.5:9b")
    output_data = {
        "timestamp": datetime.now().isoformat(),
        "input_image": Path(image_path).name,
        "model_used": model_used,
        "text": extracted_text,
        "status": "success"
    }
    
    # Save to output file
    try:
        with open(output_path, 'w', encoding='utf-8') as f:
            json.dump(output_data, f, indent=2, default=str)
        
        print(f"Text extracted and saved to: {output_path}")
        return True
        
    except Exception as e:
        print(f"[ERROR] Failed to save output: {e}", file=sys.stderr)
        return False


def main():
    parser = argparse.ArgumentParser(
        description="Process product label image with Ollama vision model"
    )
    parser.add_argument("--image-path", type=str, required=True,
                       help="Path to input image file (JPG, PNG)")
    parser.add_argument("--model", type=str, default=None,
                       help="Ollama model ID")
    parser.add_argument("--api-url", type=str, default=None,
                       help="Ollama API URL")
    parser.add_argument("--output-path", type=str, default="/tmp/label_output.json",
                       help="Path for output JSON file with extracted text")
    
    args = parser.parse_args()
    
    print("Image Vision Processor")
    print("=" * 40)
    print(f"Input image: {args.image_path}")
    
    if process_image(args.image_path, args.output_path, args.model):
        with open(args.output_path, 'r') as f:
            data = json.load(f)
        
        if data.get("status") == "success":
            text_preview = data["text"][:200] + "..." if len(data["text"]) > 200 else data["text"]
            print(f"\n[OK] Extracted {len(text_preview)} characters of text from label image.")
            # Output full extracted text for use by the calling script
            print("---EXTRACTED_TEXT_START---")
            print(data["text"])
            print("---EXTRACTED_TEXT_END---")
        else:
            print(f"\n[WARN] Extraction completed but may have errors")
    else:
        sys.exit(1)


if __name__ == "__main__":
    main()
