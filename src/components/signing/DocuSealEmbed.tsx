"use client";

import { useState, useEffect } from "react";

interface DocuSealEmbedProps {
  signingUrl: string;
  contractId: string;
  onComplete?: () => void;
}

export function DocuSealEmbed({
  signingUrl,
  contractId,
  onComplete,
}: DocuSealEmbedProps) {
  const [loaded, setLoaded] = useState(false);
  const [completed, setCompleted] = useState(false);

  useEffect(() => {
    function handleMessage(e: MessageEvent) {
      // DocuSeal posts a message when signing is finished
      if (
        e.data?.type === "docuseal:completed" ||
        e.data?.status === "completed"
      ) {
        setCompleted(true);
        onComplete?.();
      }
    }

    window.addEventListener("message", handleMessage);
    return () => window.removeEventListener("message", handleMessage);
  }, [onComplete]);

  if (completed) {
    return (
      <div className="flex flex-col items-center justify-center gap-4 rounded-xl border bg-green-50 p-12 text-center">
        <div className="text-5xl">✅</div>
        <h2 className="text-xl font-semibold text-green-800">
          Document Signed Successfully
        </h2>
        <p className="text-sm text-green-700">
          The contract is being processed. You will be notified when all
          parties have signed.
        </p>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-3">
      <div className="rounded-lg border bg-muted/30 px-4 py-2 text-sm text-muted-foreground">
        Please review and sign the document below. You can scroll within the
        frame on mobile.
      </div>

      {/* Responsive iframe container — 3:4 ratio on mobile, fixed height on desktop */}
      <div
        className="relative w-full overflow-hidden rounded-xl border shadow-md
          aspect-[3/4] lg:aspect-auto lg:h-[80vh]"
      >
        {!loaded && (
          <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 bg-background">
            <div className="h-8 w-8 animate-spin rounded-full border-4 border-primary border-t-transparent" />
            <p className="text-sm text-muted-foreground">
              Loading signing interface…
            </p>
          </div>
        )}

        <iframe
          src={signingUrl}
          className="h-full w-full border-0"
          allow="camera; microphone; fullscreen"
          title="Sign Contract Document"
          onLoad={() => setLoaded(true)}
          style={{ display: loaded ? "block" : "none" }}
        />
      </div>
    </div>
  );
}
