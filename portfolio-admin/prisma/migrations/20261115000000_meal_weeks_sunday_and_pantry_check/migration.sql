-- AlterTable
ALTER TABLE "MealWeek" ADD COLUMN "shoppingAt" TIMESTAMP(3);

-- AlterTable
ALTER TABLE "ShoppingListItem" ADD COLUMN "alreadyHave" BOOLEAN NOT NULL DEFAULT false;

-- Meal weeks now run Sunday to Saturday. Re-key each Monday week to the Sunday before it,
-- so its list stays with its Monday to Saturday dinners.
UPDATE "MealWeek" SET "weekStart" = "weekStart" - 1 WHERE EXTRACT(DOW FROM "weekStart") = 1;

-- The old weeks' Sunday dinners now belong to the following week. Create that week where it doesn't exist yet...
INSERT INTO "MealWeek" ("id", "weekStart")
SELECT DISTINCT ON (n."date") 'mw' || md5(random()::text || n."id"), n."date"
FROM "MealNight" n
JOIN "MealWeek" w ON w."id" = n."mealWeekId"
WHERE n."date" = w."weekStart" + 7
ON CONFLICT ("weekStart") DO NOTHING;

-- ...and move the dinners across
UPDATE "MealNight" n
SET "mealWeekId" = next."id"
FROM "MealWeek" w, "MealWeek" next
WHERE n."mealWeekId" = w."id"
  AND n."date" = w."weekStart" + 7
  AND next."weekStart" = n."date";
