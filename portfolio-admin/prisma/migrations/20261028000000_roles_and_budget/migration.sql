-- AlterTable
ALTER TABLE "User" ADD COLUMN     "role" TEXT NOT NULL DEFAULT 'admin';

-- CreateTable
CREATE TABLE "BudgetSettings" (
    "id" INTEGER NOT NULL DEFAULT 1,
    "weeklyPayCents" INTEGER NOT NULL DEFAULT 0,
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "BudgetSettings_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "BudgetBucket" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "weeklyCents" INTEGER,
    "targetCents" INTEGER,
    "targetDate" DATE,
    "sharePercent" INTEGER NOT NULL DEFAULT 100,
    "upAccountId" TEXT,
    "notes" TEXT,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "BudgetBucket_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "BudgetExpense" (
    "id" TEXT NOT NULL,
    "bucketId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "amountCents" INTEGER NOT NULL,
    "intervalMonths" INTEGER NOT NULL DEFAULT 12,
    "nextDue" DATE NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "BudgetExpense_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "BudgetBalance" (
    "id" TEXT NOT NULL,
    "bucketId" TEXT NOT NULL,
    "date" DATE NOT NULL,
    "balanceCents" INTEGER NOT NULL,
    "source" TEXT NOT NULL,
    "note" TEXT,
    "coverBucketId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "BudgetBalance_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "UpAccount" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "accountType" TEXT NOT NULL,
    "ownership" TEXT NOT NULL,
    "balanceCents" INTEGER NOT NULL,
    "syncedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "UpAccount_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "BudgetBucket_upAccountId_key" ON "BudgetBucket"("upAccountId");

-- CreateIndex
CREATE INDEX "BudgetExpense_bucketId_idx" ON "BudgetExpense"("bucketId");

-- CreateIndex
CREATE INDEX "BudgetBalance_bucketId_date_idx" ON "BudgetBalance"("bucketId", "date");

-- AddForeignKey
ALTER TABLE "BudgetBucket" ADD CONSTRAINT "BudgetBucket_upAccountId_fkey" FOREIGN KEY ("upAccountId") REFERENCES "UpAccount"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BudgetExpense" ADD CONSTRAINT "BudgetExpense_bucketId_fkey" FOREIGN KEY ("bucketId") REFERENCES "BudgetBucket"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BudgetBalance" ADD CONSTRAINT "BudgetBalance_bucketId_fkey" FOREIGN KEY ("bucketId") REFERENCES "BudgetBucket"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BudgetBalance" ADD CONSTRAINT "BudgetBalance_coverBucketId_fkey" FOREIGN KEY ("coverBucketId") REFERENCES "BudgetBucket"("id") ON DELETE SET NULL ON UPDATE CASCADE;

