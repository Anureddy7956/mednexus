-- CreateTable
CREATE TABLE "VoiceSession" (
    "userId" TEXT NOT NULL,
    "agent" TEXT,
    "state" JSONB NOT NULL DEFAULT '{}',
    "pending" JSONB,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "VoiceSession_pkey" PRIMARY KEY ("userId")
);

-- AddForeignKey
ALTER TABLE "VoiceSession" ADD CONSTRAINT "VoiceSession_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
