# Label Reviewer Tools Module

This module contains TypeScript tool extensions for the Pi AI agent that enable vision-based analysis, knowledge database operations, and workflow automation. Python scripts are called via subprocess as needed.

---

## Tool Organization

### By Domain

| File | Purpose | Tools |
|------|---------|-------|
| vision-tools.ts | Image/PDF processing | PDF→images, image analysis, OCR extraction |
| knowledge-tools.ts | Database search | Query product knowledge DB (via Python subprocess) |
| workflow-tools.ts | Compliance workflow | Label review, regulatory checking (TypeScript orchestration) |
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
        N[reviewLabel] -TypeScript Orchestration-. O[Inline workflow logic in TypeScript]
    end
    
    subgraph Web Utilities
        P1[webSearch] --> Q1[DuckDuckGo API (hardcoded)]
        P2[fetchUrl] --> Q2[Direct HTTP fetch]
        P3[downloadFile] --> Q3[HTTP download + local save]
    end
    
    subgraph Core Infrastructure
        R[python-runner.ts runPythonScript API]
        S[SQLite Databases: labels.db, regulations.db]
    end
    
    H --> R
    J --> R
    K --> R
    M --> R
```

### Component Hierarchy

```mermaid
graph LR
    subgraph TS Agent Layer
        T1[VisionExtension PDF + Image Analysis]
        T2[KnowledgeExtension DB Search (Python Subprocess)]
        T3[WorkflowExtension Compliance Review (TypeScript Inline)]
        T4[WebExtension Web Utils]
    end
    
    subgraph Python Scripts
        P1[src/pdf_to_images.py]
        P2[src/process_image_vision.py]
        P3[src/knowledge_db.py]
    end
    
    subgraph Core Infrastructure
        Q1[python-runner.ts Shared Execution API]
        Q2[SQLite Databases]
        Q3[data/reviews/ directory]
    end
    
    T1 --> P1
    T1 --> P2
    T2 --> P3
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
`-- requirements.txt            Python dependencies (moved to project root)

Note: workflow.py is NOT used by the agent - it's a standalone CLI utility.
      The actual workflow orchestration happens in TypeScript within workflow-tools.ts.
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
python src/knowledge_db.py --init --db-name=labels.db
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
| convertPdfToImages | Converts PDF to individual image pages | `pdf_to_images.py` |
| analyzeImage | OCR + LLM extraction of structured text | `process_image_vision.py` → `knowledge_db.py` (insert) |

### Knowledge Tools (knowledge-tools.ts)

| Tool | Description | Python Script Called |
|------|-------------|---------------------|
| searchKnowledge | Fuzzy search product knowledge DB | `knowledge_db.py` (via subprocess) |

### Workflow Tools (workflow-tools.ts)

| Tool | Description | Implementation |
|------|-------------|-----------------|
| reviewLabel | Full compliance review workflow | **TypeScript orchestration** - no Python script call. Orchestrates: `extractLabelText`, `saveToKnowledgeDb`, `searchKnowledgeDb`, inline logic for gathering regulations and formatting output. |

### Web Tools (web-tools.ts)

| Tool | Description | Backend |
|------|-------------|---------|
| webSearch | DuckDuckGo search via HTML parsing | Pi built-in HTTP client |
| fetchUrl | Fetch URL content with link extraction | Direct HTTP GET |
| downloadFile | Download file and save locally | HTTP download + local fs write |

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
3. Verify database with `python src/knowledge_db.py --status`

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

## Database Schema

### labels.db (default)

| Column | Type | Description |
|--------|------|-------------|
| source | TEXT | Source of text (e.g., image path, document ID) |
| content | TEXT | Extracted text content |
| date | TIMESTAMP | When inserted |

### regulations.db

Similar schema for regulatory compliance data.

---

## Maintenance Notes

- **Relative paths**: All Python script references use `src/` prefix, not absolute paths
- **Python location**: Resolved via `PYTHON_BIN` env var → `.venv/bin/python` → system `python3` fallback
- **Error handling**: Use formatToolError() utility for consistent error messages
- **Database schema**: Managed by Python scripts, initialized on first run
- **workflow.py**: Standalone CLI utility NOT used by agent - workflow orchestration is in TypeScript
- **Web search**: Currently hardcoded to DuckDuckGo only; no configuration for preferred sites yet

---

## Related Files

- `/app/src/agent.ts` - Main agent setup with extension registration
- `/app/src/core/python-runner.ts` - Shared Python execution API
- `/app/src/tools/vision-tools.ts` - Vision analysis tools
- `/app/src/tools/knowledge-tools.ts` - Knowledge DB tools (Python subprocess)
- `/app/src/tools/workflow-tools.ts` - Workflow orchestration (TypeScript, no Python)
- `/app/src/tools/web-tools.ts` - Web utilities (DuckDuckGo + fetch/download)
- `/src/knowledge_db.py` - SQLite DB initialization and search
- `/src/pdf_to_images.py` - PDF to image conversion
- `/src/process_image_vision.py` - OCR + LLM extraction
- `/data/reviews/` - Output directory for review reports
- `/requirements.txt` - Python dependencies (project root)
- `/README.md` - Project documentation
