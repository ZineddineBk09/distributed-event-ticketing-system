# GitHub publish guide

Step-by-step commands to publish this project to GitHub with description and topics.

## Prerequisites

- Git installed
- [GitHub CLI](https://cli.github.com/) installed and authenticated:

```bash
gh auth login
gh auth status
```

## Quick publish (recommended)

Run from the repository root:

```bash
git init
git add .
git commit -m "$(cat <<'EOF'
Initial commit: distributed event ticketing system.

NestJS microservices, Next.js UI, Redis seat holds, BullMQ checkout queue,
PostgreSQL/MongoDB polyglot persistence, and Stripe test-mode payments.
EOF
)"

gh repo create distributed-event-ticketing-system \
  --public \
  --description "High-concurrency event ticketing — NestJS microservices, Next.js, Redis, BullMQ, Stripe" \
  --source=. \
  --remote=origin \
  --push

gh repo edit \
  --add-topic nextjs \
  --add-topic nestjs \
  --add-topic typescript \
  --add-topic postgresql \
  --add-topic mongodb \
  --add-topic redis \
  --add-topic stripe \
  --add-topic microservices \
  --add-topic turborepo \
  --add-topic socketio \
  --add-topic bullmq \
  --add-topic prisma \
  --add-topic zod \
  --add-topic event-ticketing \
  --add-topic portfolio-project \
  --add-topic full-stack
```

## Verify

```bash
gh repo view --web
git remote -v
git status
```

## Repository metadata reference

| Setting | Value |
|---------|-------|
| Name | `distributed-event-ticketing-system` |
| Description | High-concurrency event ticketing — NestJS microservices, Next.js, Redis, BullMQ, Stripe |
| License | MIT |
| Topics | nextjs, nestjs, typescript, postgresql, mongodb, redis, stripe, microservices, turborepo, socketio, bullmq, prisma, zod, event-ticketing, portfolio-project, full-stack |

## Manual push (no GitHub CLI)

1. Create a new repository on [github.com/new](https://github.com/new) named `distributed-event-ticketing-system` (do **not** add README or .gitignore — this repo already has them).

2. Run:

```bash
git init
git add .
git commit -m "Initial commit: distributed event ticketing system"
git branch -M main
git remote add origin https://github.com/YOUR_USERNAME/distributed-event-ticketing-system.git
git push -u origin main
```

3. Set description and topics in the repo **About** section on GitHub.
