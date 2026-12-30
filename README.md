# Label Reviewer

AI-powered product label analysis and compliance checking system that uses vision models, OCR, knowledge databases, and regulatory requirements to review product labels.

---

## What Does This Do?

Label Reviewer helps you:
- Convert PDF documents to images for visual inspection
- Extract structured text from product label images using OCR + LLM
- Search a knowledge database of product information (organic certifications, ingredients, etc.)
- Automatically review labels against regulatory requirements (USDA organic, non-GMO, natural claims)
- Generate compliance reports

---

## Architecture Overview

### Main Execution Flow

```mermaid
graph TD
    A[Chat Interface] --> B[Agent Orchestrator]
    B --> C1[Vision Tools - Python Scripts]
    B --> C2[Knowledge Tools - Python Subprocess]
    B --> C3[Workflow Tools - TypeScript Orchestration]
    
    C1 --> D1[src/pdf_to_images.py]
    C1 --> D2[src/process_image_vision.py]
    
    C2 --> D3[src/knowledge_db.py]
    
    C3 -.Uses TypeScript orchestration.-> E4[Inline workflow logic in workflow-tools.ts]
```

### Component Layers

```mermaid
graph LR
    subgraph Agent Layer
        P1[CodingTools]
        P2[VisionExtension - Python Subprocess]
        P3[KnowledgeExtension - Python Subprocess]
        P4[WorkflowExtension - TypeScript Inline Orchestration]
        P5[WebExtension - Pi Built-in]
    end
    
    subgraph Python Scripts
        Q1[src/pdf_to_images.py]
        Q2[src/process_image_vision.py]
        Q3[src/knowledge_db.py]
        Q4[src/workflow.py - Standalone CLI, NOT used by agent]
    end
    
    subgraph Core Infrastructure
        R1[python-runner.ts Shared Execution API]
        R2[SQLite Databases: labels.db, regulations.db]
        R3[data/reviews/ directory]
    end
    
    P2 --> Q1
    P2 --> Q2
    P3 --> Q3
```

---

## Project Structure

```
label-reviewer/
|-- src/                              # Python tool scripts (standalone utilities)
|   |-- __init__.py
|   |-- knowledge_db.py              # SQLite DB + search operations
|   |-- pdf_to_images.py             # PDF -> images conversion
|   |-- process_image_vision.py      # OCR + LLM extraction
|   `-- workflow.py                  # Standalone CLI (NOT used by agent)
|
|-- app/                              # Pi TypeScript agent application
|   `-- src/
|       |-- main.ts                   # Entry point for chat interface
|       |-- agent.ts                  # Agent setup with tool extensions
|       |-- core/
|       |   |-- python-runner.ts      # Shared Python execution API
|       |   `-- model-config.js       # LLM model configuration
|       `-- tools/                    # Tool extension modules (TypeScript)
|           |-- vision-tools.ts       # PDF + image analysis tools (calls Python)
|           |-- knowledge-tools.ts    # Database search tool (calls Python)
|           |-- workflow-tools.ts     # Compliance review tool (TypeScript inline)
|           |-- web-tools.ts          # Web utilities (Pi built-in)
|           `-- README.md             # Internal docs for dev team
|
|-- data/                             # Runtime data storage
|   `-- reviews/                      # Generated compliance reports
|
|-- .venv/                           # Python virtual environment
|
|-- requirements.txt                 # Python dependencies
|
`-- README.md                        # This file
```

---

## Quick Start

### Prerequisites

- Node.js 18+ and npm/pnpm
- Python 3.10+
- Pi AI harness installed

### Installation

Navigate to project directory:

```bash
cd /home/hardworker/Documents/code/label-reviewer

# Create virtual environment (if not exists)
python3 -m venv .venv
source .venv/bin/activate  # On Windows: .venv\Scripts\activate

# Install Python dependencies for tool scripts
pip install requests python-dotenv sqlalchemy

# Set up project database (run once)
python src/knowledge_db.py --init --db-name=labels.db
```

### Running the Application

```bash
cd /home/hardworker/Documents/code/label-reviewer/app
pi run main.ts
```

The chat interface will start, and you can begin interacting with tools.

---

## Tool Reference

### Vision Tools

| Command | Description | Python Backend |
|---------|-------------|----------------|
| convert_pdf_to_images | Convert PDF to individual images | `src/pdf_to_images.py` |
| analyze_image | Extract structured text (OCR + LLM) from image | `src/process_image_vision.py` → `src/knowledge_db.py` |

### Knowledge Tools

| Command | Description | Python Backend |
|---------|-------------|-----------------|
| search_knowledge | Search product knowledge DB | `src/knowledge_db.py` (via subprocess) |

### Workflow Tools

| Command | Description | Implementation |
|---------|-------------|-----------------|
| review_label | Full compliance review workflow | **TypeScript orchestration** - no Python script. Orchestrates vision, knowledge, and web tools inline. |
| save_review_report | Save report to data/reviews/ | Node.js fs API |

---

## Workflow Examples

### 1. Convert PDF to Images

User requests PDF conversion, agent calls `convert_pdf_to_images` which runs `src/pdf_to_images.py` via subprocess.

### 2. Analyze Label Image

User uploads label image, agent uses `analyze_image` which:
- Calls `src/process_image_vision.py` for OCR + LLM extraction
- Saves extracted text to database via `src/knowledge_db.py`

### 3. Search Product Information

User asks about certifications, agent queries knowledge DB via `search_knowledge` → runs `src/knowledge_db.py` subprocess.

### 4. Full Compliance Review

User requests full compliance check, `review_label` orchestrates:
1. `extractLabelText` (calls Python vision tool)
2. `saveToKnowledgeDb` (calls Python DB tool)
3. Inline gathering of regulations from knowledge DB and web
4. Formats evidence bundle with TypeScript
5. Returns results - NO Python workflow.py called

### 5. Web Search Fallback

When local database search returns no results, the workflow automatically falls back to DuckDuckGo web search via Pi's built-in `searchWeb` tool.

---

## Architecture Details

### Tool Execution Pattern

All tools use python-runner.ts for consistent execution:

```typescript
import { runPythonScript, formatToolError } from "../core/python-runner.js";

const scriptPath = path.join("src", "pdf_to_images.py");
await runPythonScript(scriptPath, ["all", `--pdf-path=${args.pdf_path}`]);
```

### Python Binary Resolution

The runner resolves Python binary in this order:
1. `PYTHON_BIN` environment variable
2. `.venv/bin/python`
3. System `python3`

### Workflow Orchestration Pattern

**Important**: The main workflow orchestration happens entirely in **TypeScript** within `workflow-tools.ts`, NOT by calling Python's `workflow.py`.

The `reviewLabel` tool:
1. Calls vision tools (Python subprocess via python-runner)
2. Calls knowledge tools (Python subprocess via python-runner)
3. Performs inline TypeScript logic for regulation gathering and result formatting
4. Returns complete evidence bundle

No direct call to Python's `workflow.py` occurs during normal agent operation.

### Error Handling

All tools use formatToolError() for consistent error messages.

---

## Testing Tools

1. Start the agent and try tool commands directly in chat
2. Check DB integrity with: `python src/knowledge_db.py --status`
3. Test individual scripts:
   ```bash
   python src/pdf_to_images.py --help
   python src/knowledge_db.py --search test
   ```

---

## Dependencies

### Python (requirements.txt)

- requests>=2.31.0 - HTTP requests for LLM API calls
- sqlalchemy>=2.0.0 - Database ORM for SQLite
- python-dotenv>=1.0.0 - Environment variable loading

### Node.js

- Node.js 18+ with npm/pnpm
- Pi AI framework dependencies (auto-installed by pi)

---

## Maintenance Notes

- Python scripts live in /src/ as standalone utilities, NOT imported as modules
- `workflow.py` is a standalone CLI utility NOT used by the agent - orchestration is in TypeScript
- Database auto-initialized on first run; schema defined in knowledge_db.py
- Generated reports stored in data/reviews/ with timestamps
- Web search currently uses only DuckDuckGo (hardcoded in web-tools.ts)
- Check Pi built-in error reporting via chat interface

---

## Related Documentation

- [Tools Module README](./app/src/tools/README.md) - Detailed tools module documentation
- [Python runner API](./app/src/core/python-runner.ts) - Shared execution utilities
- [Vision Tools Implementation](./app/src/tools/vision-tools.ts) - Image processing
- [Knowledge Tools Implementation](./app/src/tools/knowledge-tools.ts) - DB search
- [Workflow Tools Implementation](./app/src/tools/workflow-tools.ts) - Compliance review
- [Web Tools Implementation](./app/src/tools/web-tools.ts) - Search/fetch/download
- [Python Scripts](./src/) - Standalone Python utilities
- [Pi AI Framework](https://github.com/earendil-works/pi-durable) - Underlying platform

---

## Database Files

### labels.db (default)
Location: `src/data/knowledge/labels.db` (or configurable via --db-name)
Purpose: Stores extracted label text with date tracking for later search

### regulations.db
Location: `src/data/knowledge/regulations.db`
Purpose: Regulatory compliance data

Both use SQLite FTS5 for full-text search.
