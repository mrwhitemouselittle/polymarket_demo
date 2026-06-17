# Polymarket Demo

一个简化版预测市场后端 demo，按作业 PDF 实现用户余额、充值、下注、结算、取消、幂等、状态机、append-only ledger 和管理员对账。

金额单位使用整数 demo credits，避免浮点金额导致账务误差。WIN 结算采用固定 2x 总返还：返还本金并获得等额盈利。

## 技术栈

- Next.js App Router
- TypeScript
- Prisma + SQLite
- Vitest
- Tailwind CSS

## 架构

- `app/api/**/route.ts`: HTTP controller，只负责读取参数、解析 JSON、映射错误响应。
- `lib/market-service.ts`: 核心业务层，包含充值、下注、结算、取消、对账逻辑。
- `lib/db.ts`: Prisma Client 初始化，使用 `@prisma/adapter-better-sqlite3` 连接 SQLite。
- `prisma/schema.prisma`: 数据模型、枚举、索引与幂等唯一约束。
- `prisma/seed.mjs`: 静态用户与初始余额账本 seed。
- `tests/market-service.test.ts`: 核心服务测试。

余额变更集中在 `appendLedger` 中完成：先在事务内更新 `User.balance`，再追加 `LedgerEntry`。业务代码不直接散落修改余额，保证余额与账本 sum 可对账。

## 数据模型

- `User`: `id`, `username`, `balance`, `createdAt`
- `Bet`: `userId`, `gameId`, `amount`, `status`, `result`, `payout`, `idempotencyKey`
- `LedgerEntry`: `userId`, `betId`, `type`, `amount`, `idempotencyKey`

账本类型：

- `DEPOSIT`: 充值或初始 seed 余额
- `BET_DEBIT`: 下单扣款，金额为负数
- `BET_CREDIT`: WIN 结算发奖，金额为正数
- `BET_REFUND`: 取消订单退款，金额为正数

下注状态机：

- `PLACED -> SETTLED`
- `PLACED -> CANCELLED`
- `SETTLED` 与 `CANCELLED` 是终态，不允许再次变更

## 运行

```bash
pnpm install
pnpm db:generate
pnpm db:migrate
pnpm dev
```

默认数据库地址在 `.env`：

```bash
DATABASE_URL="file:./prisma/dev.db"
```

`pnpm db:migrate` 会执行迁移并运行 seed，预置用户：

- `alice`: 1000
- `bob`: 1000
- `carol`: 500

## 测试

```bash
pnpm test
```

测试脚本会自动：

1. 生成 Prisma Client
2. 重建独立测试库 `prisma/test.db`
3. 执行 seed
4. 运行 Vitest

已覆盖用例：

- 充值成功后余额正确增加
- 充值幂等，多次请求只生效一次
- 相同充值 key 金额不同返回 `409 Conflict`
- 余额不足时下注失败
- 下注幂等，多次请求只创建一次 bet 和扣款账本
- WIN 结算后余额正确增加
- 已结算订单不允许重复结算

## API

所有需要幂等的接口必须传：

```http
Idempotency-Key: <string>
```

### 充值

```http
POST /api/users/:id/deposit
Content-Type: application/json
Idempotency-Key: deposit-001

{ "amount": 100 }
```

- 成功：余额增加，追加 `DEPOSIT`
- 重复同 key 同金额：返回已存在结果，不重复入账
- 重复同 key 不同金额：`409 Conflict`

### 下注

```http
POST /api/bets
Content-Type: application/json
Idempotency-Key: bet-001

{ "userId": 1, "gameId": "btc-100k", "amount": 100 }
```

- 余额足够：创建 `Bet(PLACED)`，追加 `BET_DEBIT`
- 余额不足：返回 `400 INSUFFICIENT_FUNDS`
- 重复同 key 同参数：返回同一笔 bet，不重复扣款

### 结算

```http
POST /api/bets/:id/settle
Content-Type: application/json

{ "result": "WIN" }
```

```http
POST /api/bets/:id/settle
Content-Type: application/json

{ "result": "LOSE" }
```

- `WIN`: 状态变为 `SETTLED`，追加 `BET_CREDIT`
- `LOSE`: 状态变为 `SETTLED`，不返还余额
- 非 `PLACED` 订单：`409 Conflict`

### 取消

```http
POST /api/bets/:id/cancel
```

- 仅允许 `PLACED`
- 状态变为 `CANCELLED`
- 追加 `BET_REFUND`

### 管理员对账

```http
GET /api/admin/reconcile?userId=1
```

返回：

- 当前 `User.balance`
- ledger 推导余额
- 各订单状态统计
- 异常列表：缺少扣款、重复结算、退款缺失、LOSE 却存在发奖
