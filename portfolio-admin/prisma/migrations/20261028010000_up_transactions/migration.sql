-- CreateTable
CREATE TABLE "UpCategory" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "parentId" TEXT,
    "bucketId" TEXT,

    CONSTRAINT "UpCategory_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "UpTransaction" (
    "id" TEXT NOT NULL,
    "accountId" TEXT NOT NULL,
    "date" DATE NOT NULL,
    "description" TEXT NOT NULL,
    "amountCents" INTEGER NOT NULL,
    "categoryId" TEXT,
    "parentCategoryId" TEXT,
    "categorizable" BOOLEAN NOT NULL,
    "isTransfer" BOOLEAN NOT NULL,
    "status" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "UpTransaction_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "UpCategory_bucketId_idx" ON "UpCategory"("bucketId");

-- CreateIndex
CREATE INDEX "UpTransaction_date_idx" ON "UpTransaction"("date");

-- CreateIndex
CREATE INDEX "UpTransaction_createdAt_idx" ON "UpTransaction"("createdAt");

-- CreateIndex
CREATE INDEX "UpTransaction_categoryId_idx" ON "UpTransaction"("categoryId");

-- AddForeignKey
ALTER TABLE "UpCategory" ADD CONSTRAINT "UpCategory_bucketId_fkey" FOREIGN KEY ("bucketId") REFERENCES "BudgetBucket"("id") ON DELETE SET NULL ON UPDATE CASCADE;

