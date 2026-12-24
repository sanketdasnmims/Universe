.PHONY: setup dev test build data serve

setup:            ## Install everything
	python3 -m venv .venv
	.venv/bin/pip install -e "backend[dev,pipeline]"
	cd frontend && npm ci

dev:              ## API on :8000 and the simulator on :5173
	@trap 'kill 0' INT; \
	(cd backend && ../.venv/bin/uvicorn universe_api.main:app --reload --port 8000) & \
	(cd frontend && npm run dev) & wait

test:             ## All checks
	cd backend && ../.venv/bin/ruff check . && ../.venv/bin/pytest -q
	cd frontend && npm test && npm run typecheck

data:             ## Rebuild frontend data after editing backend/catalog/*.yaml
	cd backend && ../.venv/bin/python -m universe_api.pipeline.export

build:            ## Production build
	cd frontend && npm run build

serve: build      ## One process serving API and simulator on :8000
	cd backend && ../.venv/bin/uvicorn universe_api.main:app --port 8000
