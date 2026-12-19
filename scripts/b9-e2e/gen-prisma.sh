#!/usr/bin/env bash
# Regenerate the engine-less Prisma client in a sandbox that cannot download the engine (see B8 notes).
cd /home/claude/b8/b6/backend
sed 's/provider = "prisma-client-js"/provider = "prisma-client-js"\n  engineType = "client"\n  previewFeatures = ["queryCompiler", "driverAdapters"]/' prisma/schema.prisma > prisma/zz-gen.prisma
touch /tmp/fake.node
PRISMA_QUERY_ENGINE_LIBRARY=/tmp/fake.node PRISMA_SCHEMA_ENGINE_BINARY=/bin/true PRISMA_ENGINES_CHECKSUM_IGNORE_MISSING=1 npx prisma generate --schema prisma/zz-gen.prisma 2>&1 | tail -3
rm -f prisma/zz-gen.prisma
