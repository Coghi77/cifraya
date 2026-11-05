# Graph Report - cifraya  (2026-11-04)

## Corpus Check
- cluster-only mode — file stats not available

## Summary
- 519 nodes · 747 edges · 80 communities (33 shown, 19 thin omitted)
- Extraction: 99% EXTRACTED · 1% INFERRED · 0% AMBIGUOUS · INFERRED: 6 edges (avg confidence: 0.85)
- Token cost: 0 input · 0 output

## Graph Freshness
- Built from commit: `5d57e9dc`
- Run `git rev-parse HEAD` and compare to check if the graph is stale.
- Run `graphify update .` after code changes (no API cost).

## Community Hubs (Navigation)
- Community 0
- Community 1
- Community 2
- Community 3
- Community 4
- Community 5
- Community 6
- Community 7
- Community 8
- Community 9
- Community 10
- Community 11
- Community 12
- Community 13
- Community 14
- Community 15
- Community 16
- Community 17
- Community 18
- Community 19
- Community 20
- Community 21
- Community 22
- Community 23
- Community 24
- Community 25
- Community 26
- Community 27
- Community 28
- Community 29
- Community 30
- Community 31
- Community 32
- Community 33
- Community 34
- Community 35
- Community 36
- Community 37
- Community 38
- Community 39
- Community 40
- Community 41
- Community 42
- Community 43
- Community 44
- Community 45
- Community 57
- Community 58
- Community 59
- Community 60
- Community 61
- Community 79

## God Nodes (most connected - your core abstractions)
1. `react` - 24 edges
2. `compilerOptions` - 15 edges
3. `Confirmation()` - 13 edges
4. `scripts` - 11 edges
5. `lucide-react` - 10 edges
6. `reverseNumber()` - 9 edges
7. `createReservation()` - 9 edges
8. `api()` - 8 edges
9. `loadAdmin()` - 8 edges
10. `CardCatalogAdmin()` - 8 edges

## Surprising Connections (you probably didn't know these)
- `submit()` --calls--> `preparePhoto()`  [EXTRACTED]
  apps/web/src/AdminSale.tsx → apps/web/src/preparePhoto.ts
- `generateNumbers()` --calls--> `trackRaffleStep()`  [EXTRACTED]
  apps/web/src/App.tsx → apps/web/src/metaPixel.ts
- `refreshReservation()` --calls--> `trackPurchase()`  [EXTRACTED]
  apps/web/src/App.tsx → apps/web/src/metaPixel.ts
- `reserve()` --calls--> `trackRaffleStep()`  [EXTRACTED]
  apps/web/src/App.tsx → apps/web/src/metaPixel.ts
- `createReservation()` --calls--> `invertedValues()`  [EXTRACTED]
  apps/api/src/server.ts → apps/api/src/invertedNumbers.ts

## Import Cycles
- None detected.

## Communities (80 total, 19 thin omitted)

### Community 0 - "Community 0"
Cohesion: 0.06
Nodes (42): addPhotos(), AdminReservation, api(), ApiError, createRaffle(), expireAdminSession(), generateNumbers(), goHome() (+34 more)

### Community 1 - "Community 1"
Cohesion: 0.06
Nodes (29): AdminParticipantDetail(), money(), numberLabel(), ParticipantResponse, Reservation, statusLabel(), AdminRaffleDetail(), publishWinner() (+21 more)

### Community 2 - "Community 2"
Cohesion: 0.11
Nodes (21): cards, showcaseOrder, blank(), blankCard(), Card, CardCatalogAdmin(), edit(), load() (+13 more)

### Community 3 - "Community 3"
Cohesion: 0.09
Nodes (20): validAdminCredential(), drawFields, resolveDrawSchedule(), composeLotteryNumber(), validPrizeSources(), createPublicCache(), app, campaignInput (+12 more)

### Community 4 - "Community 4"
Cohesion: 0.08
Nodes (23): dependencies, lucide-react, react, react-dom, devDependencies, @types/react, @types/react-dom, typescript (+15 more)

### Community 5 - "Community 5"
Cohesion: 0.14
Nodes (19): chooseManually(), lookupTickets(), Fbq, funnelSeen, FunnelStep, pageView(), purchaseEventId(), startMetaPixel() (+11 more)

### Community 6 - "Community 6"
Cohesion: 0.12
Nodes (16): compilerOptions, allowImportingTsExtensions, isolatedModules, jsx, lib, module, moduleResolution, noEmit (+8 more)

### Community 7 - "Community 7"
Cohesion: 0.14
Nodes (3): database, proof, require

### Community 8 - "Community 8"
Cohesion: 0.17
Nodes (9): cardCollectionInput, cardCollectionUpdate, httpsUrl, normalizePrizeInput(), day, purchaseDates, purchaseDateWhere(), input (+1 more)

### Community 9 - "Community 9"
Cohesion: 0.26
Nodes (8): "Campaign", "EntryNumber", "Reservation", "CampaignPhoto", "PricePackage", "Winner", "NumberProposal", "PaymentProof"

### Community 10 - "Community 10"
Cohesion: 0.38
Nodes (8): chooseBaseNumbers(), invertedValues(), reverseNumber(), inversePrizeNumber(), prizeList, HOLD_MS, selectable(), selectNumbers()

### Community 11 - "Community 11"
Cohesion: 0.22
Nodes (7): contentSecurityPolicy, registerSecurityHeaders(), Campaign, registerSeo(), sitemap(), xml(), fastify

### Community 12 - "Community 12"
Cohesion: 0.18
Nodes (11): scripts, build, db:deploy, db:generate, db:migrate, db:seed, dev, dev:api (+3 more)

### Community 13 - "Community 13"
Cohesion: 0.20
Nodes (8): tsx, name, private, type, version, @fastify/cors, @fastify/static, sharp

### Community 14 - "Community 14"
Cohesion: 0.24
Nodes (7): config, digest(), Media, r2Enabled, readMedia(), storeMedia(), @aws-sdk/client-s3

### Community 15 - "Community 15"
Cohesion: 0.20
Nodes (9): @prisma/client, tsx, typescript, name, packageManager, private, version, prisma (+1 more)

### Community 16 - "Community 16"
Cohesion: 0.22
Nodes (9): dependencies, @aws-sdk/client-s3, exceljs, fastify, @fastify/cors, @fastify/static, @prisma/client, sharp (+1 more)

### Community 17 - "Community 17"
Cohesion: 0.36
Nodes (8): createEmailWorker(), drain(), kick(), emailConfigured(), enqueuePaymentEmail(), escapeHtml(), paymentEmail(), retryableEmailStatus()

### Community 18 - "Community 18"
Cohesion: 0.28
Nodes (8): broadcast(), createReservation(), emailWorker, expireReservations, sessionKey(), timer, purchaseOffer(), validStickerQuantity()

### Community 19 - "Community 19"
Cohesion: 0.22
Nodes (8): compilerOptions, esModuleInterop, module, moduleResolution, resolveJsonModule, skipLibCheck, strict, target

### Community 20 - "Community 20"
Cohesion: 0.57
Nodes (6): metaConfigured(), metaPixelId(), normalizePhone(), purchasePayload(), sendMetaPurchase(), sha256()

### Community 21 - "Community 21"
Cohesion: 0.24
Nodes (4): createReservationExpirer(), raffleSales(), SaleRow, salesWorkbook()

### Community 22 - "Community 22"
Cohesion: 0.29
Nodes (6): compilerOptions, outDir, rootDir, extends, include, ../../tsconfig.json

### Community 23 - "Community 23"
Cohesion: 0.43
Nodes (7): AdminSale(), random(), request(), reset(), select(), submit(), money()

### Community 24 - "Community 24"
Cohesion: 0.38
Nodes (5): MoreWinners(), positionName, prizeFor(), WinnerResult, WinnersPodium()

### Community 25 - "Community 25"
Cohesion: 0.33
Nodes (6): scripts, build, dev, start, test, typecheck

### Community 27 - "Community 27"
Cohesion: 0.33
Nodes (6): devDependencies, prisma, @prisma/client, tsx, @types/node, typescript

### Community 28 - "Community 28"
Cohesion: 0.33
Nodes (6): deepmerge-ts, exceljs>uuid, fast-uri@3, fast-uri@4, pnpm, overrides

### Community 29 - "Community 29"
Cohesion: 0.50
Nodes (3): issueAdminSession(), verifyAdminSession(), adminAuthorized()

### Community 30 - "Community 30"
Cohesion: 0.50
Nodes (3): cache, pending, photoVariant()

### Community 31 - "Community 31"
Cohesion: 0.50
Nodes (3): inventory, inventorySet, times

### Community 32 - "Community 32"
Cohesion: 0.50
Nodes (3): createdAt, sample, exceljs

### Community 34 - "Community 34"
Cohesion: 0.67
Nodes (3): devDependencies, tsx, typescript

## Knowledge Gaps
- **165 isolated node(s):** `Option`, `DrawMode`, `EditableRaffle`, `AdminReservation`, `LookupResult` (+160 more)
  These have ≤1 connection - possible missing edges or undocumented components. (Counts symbols only; 265 node(s) total have ≤1 connection when file, concept and rationale nodes are included.)
- **19 thin communities (<3 nodes) omitted from report** — run `graphify query` to explore isolated nodes.

## Suggested Questions
_Questions this graph is uniquely positioned to answer:_

- **Why does `react` connect `Community 1` to `Community 0`, `Community 2`, `Community 4`, `Community 5`, `Community 24`?**
  _High betweenness centrality (0.045) - this node is a cross-community bridge._
- **Why does `@prisma/client` connect `Community 15` to `Community 13`?**
  _High betweenness centrality (0.017) - this node is a cross-community bridge._
- **Why does `typescript` connect `Community 15` to `Community 13`?**
  _High betweenness centrality (0.017) - this node is a cross-community bridge._
- **What connects `Option`, `DrawMode`, `EditableRaffle` to the rest of the system?**
  _165 weakly-connected nodes found - possible documentation gaps or missing edges._
- **Should `Community 0` be split into smaller, more focused modules?**
  _Cohesion score 0.055944055944055944 - nodes in this community are weakly interconnected._
- **Should `Community 1` be split into smaller, more focused modules?**
  _Cohesion score 0.06485671191553545 - nodes in this community are weakly interconnected._
- **Should `Community 2` be split into smaller, more focused modules?**
  _Cohesion score 0.10752688172043011 - nodes in this community are weakly interconnected._