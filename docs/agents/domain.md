# Domain docs

Use a single-context layout for this repository.

Before domain or architecture exploration:

1. Read `GLOSSARY.md` at the repository root, if it exists.
2. Read decisions in `docs/adr/` that concern the work, if the directory exists.

If either is absent, proceed silently. Do not create empty placeholders.
The domain-modeling workflow creates terms and decision records when they are resolved.

Use the glossary's domain terms in issues, proposals, hypotheses, and tests.
If a required term is missing, check existing project language before proposing a new term.
Flag a missing definition for the domain-modeling workflow.

If a proposal contradicts an ADR, name the ADR and explain why it needs reconsideration.
Do not silently override an existing decision.

Keep definitions in `GLOSSARY.md`, decisions in `docs/adr/`, and issue status in GitHub Issues.
This repo-local GLOSSARY naming replaces the inherited CONTEXT naming for domain definitions.
