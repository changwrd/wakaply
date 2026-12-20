.PHONY: install dev build start typecheck lint test test-browser db-setup db-migrate test-db check clean

install:
	npm install

dev:
	npm run dev

build:
	npm run build

start:
	npm run start

typecheck:
	npm run typecheck

lint:
	npm run lint

test:
	npm test

test-browser:
	npm run test:browser

db-setup:
	npm run db:setup

db-migrate:
	npm run db:migrate

test-db:
	npm run test:db

check: typecheck lint test build

clean:
	rm -rf .next test-results playwright-report
