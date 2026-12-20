"use client";

import { useRef } from "react";
import { DeleteIcon } from "@/lib/icons";
import { Button } from "@/components/ui/button";
import { PageHeader } from "@/components/ds/page-header";
import { useChat } from "@/components/chat/chat-provider";
import { ChatMessages } from "@/components/chat/chat-messages";
import { ChatInput } from "@/components/chat/chat-input";
import { useKeyboardLayout } from "@/components/chat/use-keyboard-layout";

export default function ChatPage() {
  const { items, messages, isLoading, sendMessage, clearHistory } = useChat();
  const pageRef = useRef<HTMLDivElement>(null);
  useKeyboardLayout(pageRef);

  return (
    <div ref={pageRef} data-fill-page className="flex h-full flex-col gap-3">
      <ChatMessages
        items={items}
        isLoading={isLoading}
        className="px-0 pt-0"
        contentClassName="mx-auto w-full max-w-3xl"
        header={
          // Scrolls away with the conversation on phones; stays on top from lg up.
          <PageHeader
            title="Advisor"
            className="bg-background pb-3 lg:sticky lg:top-0 lg:z-10 lg:border-b lg:border-border"
            action={
              messages.length > 0 && (
                <Button
                  variant="ghost"
                  size="sm"
                  className="gap-1.5 text-muted-foreground"
                  onClick={clearHistory}
                >
                  <DeleteIcon className="size-4" />
                  Clear history
                </Button>
              )
            }
          />
        }
      />
      <div className="mx-auto w-full max-w-3xl shrink-0 rounded-xl border border-border bg-card">
        <ChatInput
          onSend={sendMessage}
          disabled={isLoading}
          hasHistory={items.length > 0}
          onUndo={() => sendMessage("undo last")}
        />
      </div>
    </div>
  );
}
