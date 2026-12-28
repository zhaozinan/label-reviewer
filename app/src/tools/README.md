# Label Reviewer Tools Module

This module contains TypeScript tool extensions for the Pi AI agent that enable vision-based analysis, knowledge database operations, and workflow automation using Python backend scripts.

---

## Tool Organization

### By Domain

| File | Purpose | Tools |
|------|---------|-------|
| vision-tools.ts | Image/PDF processing | PDF->images, image analysis, OCR extraction |
| knowledge-tools.ts | Database search | Query product knowledge DB |
| workflow-tools.ts | Compliance workflow | Label review, regulatory checking |
| web-tools.ts | Web utilities | Search, fetch, download (Pi built-in) |

---

## Architecture Diagram

### Tool Execution Flow

```mermaid
graph TD
    A[Main Agent] --> B[VisionExtension]
    A --> C[KnowledgeExtension]
    A --> D[WorkflowExtension]
    
    subgraph Vision Tools
        G[convertPdfToImages] -.Python Script.-> H[src/pdf_to_images.py]
        I[analyzeImage] -.Python Script.-> J[src/process_image_vision.py]
        I -.DB Insert.-> K[src/knowledge_db.py]
    end
    
    subgraph Knowledge Tools
        L[searchKnowledge] -.Search Query.-> M[src/knowledge_db.py]
    end
    
    subgraph Workflow Tools
        N[reviewLabel] -.Workflow.-> O[src/workflow.py]
    end
    
    subgraph Core Infrastructure
        P[python-runner.ts runPythonScript API]
    end
    
    H --> P
    J --> P
    K --> P
    M --> P
    O --> P
```

### Component Hierarchy

```mermaid
graph LR
    subgraph TS Agent Layer
        P1[CodingTools]
        P2[VisionExtension PDF + Image Analysis]
        P3[KnowledgeExtension DB Search]
        P4[WorkflowExtension Compliance Review]
        P5[WebExtension Web Utils]
    end
    
    subgraph Python Backend
        Q1[src/pdf_to_images.py]
        Q2[src/process_image_vision.py]
        Q3[src/knowledge_db.py]
        Q4[src/workflow.py]
    end
    
    subgraph Core Infrastructure
        R1[python-runner.ts Shared Execution API]
        R2[SQLite Database]
        R3[data/reviews/ directory]
    end
    
    P2 --> Q1
    P2 --> Q2
    P3 --> Q3
    P4 --> Q4
```

---

## Python Scripts Location

All Python scripts are located in /src/ (not inside processors/):

```
src/
|-- __init__.py                 Package marker
|-- knowledge_db.py             SQLite DB for product info & search
|-- pdf_to_images.py            PDF -> image conversion
|-- process_image_vision.py     OCR + LLM text extraction from images
|-- read_knowledge.py           Knowledge retrieval utilities
|-- workflow.py                 Label review orchestration
`-- requirements.txt            Python dependencies (moved to project root)
```

---

## How to Run

### 1. Setup Environment

```bash
cd /home/hardworker/Documents/code/label-reviewer

# Create virtual environment (if needed)
python3 -m venv .venv
source .venv/bin/activate

# Install Python dependencies for tool scripts
pip install requests python-dotenv sqlalchemy

# Set up project database (run once)
python workflow.py --init-db
```

### 2. Start the Agent

From the project root:

```bash
cd /home/hardworker/Documents/code/label-reviewer/app
pi run main.ts
```

### 3. Use Tools in Session

Once running, you can invoke tools directly:

**Convert PDF to images:**
```
convert_pdf_to_images(pdf_path="src/sample.pdf")
```

**Analyze an image:**
```
analyze_image(image_path="/path/to/label.jpg")
```

**Search knowledge DB:**
```
search_knowledge(query="organic certification")
```

**Review label compliance:**
```
review_label(image_path="/path/to/label.jpg", regulations="organic,natural,non-gmo")
```

---

## Tool Implementation Details

### Vision Tools (vision-tools.ts)

| Tool | Description | Python Script Called |
|------|-------------|---------------------|
| convertPdfToImages | Converts PDF to individual image pages | pdf_to_images.py |
| analyzeImage | OCR + LLM extraction of structured text | process_image_vision.py + knowledge_db.py (insert) |

### Knowledge Tools (knowledge-tools.ts)

| Tool | Description | Python Script Called |
|------|-------------|---------------------|
| searchKnowledge | Fuzzy search product knowledge DB | knowledge_db.py |

### Workflow Tools (workflow-tools.ts)

| Tool | Description | Python Script Called |
|------|-------------|---------------------|
| reviewLabel | Full compliance review workflow | workflow.py |

---

## Core Module: python-runner.ts

The shared module that provides a consistent API for executing Python scripts:

```typescript
import { runPythonScript, formatToolError } from "./core/python-runner.js";

// Example usage in tool execute function:
const scriptRelPath = path.join("src", "pdf_to_images.py");
await runPythonScript(scriptRelPath, ["all", `--pdf-path=${args.pdf_path}`]);
```

Features:
- Handles Python binary resolution (.venv/bin/python -> python3)
- Standardized error formatting via formatToolError()
- Relative path support for script locations

---

## Testing Tools

Each tool has its own test case in the agent's system prompt or can be tested manually:

1. Start the agent and type tool invocations directly
2. Check outputs in chat responses
3. Verify database with `python knowledge_db.py --status`

---

## Extension Export Pattern

Each extension exports a defineExtension object with tools array:

```typescript
export const VisionExtension = defineExtension({
  name: "vision_tools",
  tools: [convertPdfToImages, analyzeImage]
});
```

This pattern allows Pi's registry to discover and install all extensions automatically.

---

## Python Dependencies (requirements.txt)

```
requests>=2.31.0  HTTP requests for LLM API calls
sqlalchemy>=2.0.0 Database ORM
python-dotenv>=1.0.0 Environment variable loading
# Add other dependencies as tools are added
```

---

## Maintenance Notes

- Relative paths: All Python script references use src/ prefix, not absolute paths
- Python location: Resolved via PYTHON_BIN env var -> .venv/bin/python -> python3 fallback
- Error handling: Use formatToolError() utility for consistent error messages
- Database schema: Managed by knowledge_db.py, runs on startup

---

## Related Files

- /app/src/agent.ts - Main agent setup with extension registration
- /app/src/core/python-runner.ts - Shared Python execution API
- /data/reviews/ - Output directory for review reports
- /requirements.txt - Python dependencies (project root)
- /README.md - Project documentation
