# Copilot Instructions for Restaurant POS Redesign

## Project Structure
We are refactoring a monolithic Flask/SocketIO POS system into a modular architecture.

## Current State
- `app.py` - 5000+ lines (monolithic)
- `dashboard.js` - 5000+ lines (monolithic)
- Everything tightly coupled

## Target Architecture
Follow the directory structure in `docs/architecture.md`

## Key Principles
1. **Never duplicate code** - Extract to utils/services
2. **Single responsibility** - One file = one concern
3. **Import via __init__.py** - Use clean exports
4. **Preserve functionality** - No breaking changes during migration

## Naming Conventions
- Backend files: `snake_case.py`
- Frontend files: `camelCase.js`
- Classes: `PascalCase`
- Functions: `snake_case` (Python), `camelCase` (JS)

## When Generating Code
1. Add proper docstrings/comments
2. Include error handling
3. Follow existing patterns from the original code
4. Keep dependencies minimal