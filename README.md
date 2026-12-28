# Label Reviewer

AI-powered product label analysis and compliance checking system that uses vision models, OCR, and regulatory knowledge bases to review product labels.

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
    B --> C1[Vision Tools]
    B --> C2[Knowledge Tools]
    B --> C3[Workflow Tools]
    
    C1 --> D1[src/pdf_to_images.py]
    C1 --> D2[src/process_image_vision.py]
    
    C2 --> D3[src/knowledge_db.py]
    
    C3 --> D4[src/workflow.py]
```

### Component Layers

```mermaid
graph LR
    subgraph Agent Layer
        P1[CodingTools]
        P2[VisionExtension]
        P3[KnowledgeExtension]
        P4[WorkflowExtension]
        P5[WebExtension]
    end
    
    subgraph Python Scripts
        Q1[src/pdf_to_images.py]
        Q2[src/process_image_vision.py]
        Q3[src/knowledge_db.py]
        Q4[src/workflow.py]
    end
    
    subgraph Core Infrastructure
        R1[python-runner.ts Shared API]
        R2[SQLite Database]
        R3[data/reviews/ directory]
    end
```

---

## Project Structure

```
label-reviewer/
|-- src/                              # Python tool scripts
|   |-- __init__.py
|   |-- knowledge_db.py              # SQLite DB + search operations
|   |-- pdf_to_images.py             # PDF -> images conversion
|   |-- process_image_vision.py      # OCR + LLM extraction
|   |-- read_knowledge.py            # Knowledge retrieval utilities
|   `-- workflow.py                  # Compliance review orchestration
|
|-- app/                              # Pi TypeScript agent application
|   `-- src/
|       |-- main.ts                   # Entry point for chat interface
|       |-- agent.ts                  # Agent setup with tool extensions
|       |-- core/
|       |   |-- python-runner.ts      # Shared Python execution API
|       |   `-- model-config.js       # LLM model configuration
|       `-- tools/                    # Tool extension modules
|           |-- vision-tools.ts       # PDF + image analysis tools
|           |-- knowledge-tools.ts    # Database search tool
|           |-- workflow-tools.ts     # Compliance review tool
|           |-- web-tools.ts          # Web utilities (search, fetch)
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
python workflow.py --init-db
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

| Command | Description |
|---------|-------------|
| convert_pdf_to_images | Convert PDF to individual images |
| analyze_image | Extract structured text (OCR + LLM) from image |

### Knowledge Tools

| Command | Description |
|---------|-------------|
| search_knowledge | Search product knowledge DB |

### Workflow Tools

| Command | Description |
|---------|-------------|
| review_label | Full compliance review workflow |

---

## Workflow Examples

### 1. Convert PDF to Images

User requests PDF conversion, agent calls convert_pdf_to_images script.

### 2. Analyze Label Image

User uploads label image, agent uses analyze_image for OCR and LLM extraction, saves results to database.

### 3. Search Product Information

User asks about certifications, agent queries knowledge DB via search_knowledge.

### 4. Full Compliance Review

User requests full compliance check, workflow orchestrates multi-step review process and generates report in data/reviews/.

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
1. PYTHON_BIN environment variable
2. .venv/bin/python
3. System python3

### Error Handling

All tools use formatToolError() for consistent error messages.

---

## Testing Tools

1. Start the agent and try tool commands directly in chat
2. Check DB integrity with: `python knowledge_db.py --status`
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

- Python scripts live in /src/, not inside processors/
- Database auto-initialized on first run; schema defined in knowledge_db.py
- Generated reports stored in data/reviews/ with timestamps
- Check Pi built-in error reporting via chat interface

---

## Related Documentation

- [Tools Module README](./app/src/tools/README.md) - Detailed tools module documentation
- [Python runner API](./app/src/core/python-runner.ts) - Shared execution utilities
- [Pi AI Framework](https://github.com/earendil-works/pi-durable) - Underlying platform

---

## License

MIT License - see LICENSE file for details.
