-- AlterTable
ALTER TABLE "WebhookCall" ADD COLUMN     "eventId" TEXT,
ADD COLUMN     "eventType" TEXT,
ALTER COLUMN "event" DROP NOT NULL;
