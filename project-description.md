This is an automatic label reviewer.

Capabilities:
It uses LLM's vision mode to extract texts from label images. 
It can carry out internet search for relevant regulations.
It uses latest regulations to review extracted label claims.
It generates label review report.
It can retrieve domain knowledge and use domain knowledge to tailor review report.

Features:
It's based on the pi-durable agentic harness.
The frontend is written in typescript in /app directory. Needed tools are written in Python in /src directory. Clients folder is found in /labels, with source-image/ and extracted-text/ directories.
Tools needed: text extraction; internet search; coding (read/write).