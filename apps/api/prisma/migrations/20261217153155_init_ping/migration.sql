-- CreateTable
CREATE TABLE "ping" (
    "id" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ping_pkey" PRIMARY KEY ("id")
);
