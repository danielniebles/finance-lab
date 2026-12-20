"use client";

import { useEffect, useLayoutEffect, useRef, type ReactNode, type RefObject } from "react";
import Image from "next/image";
import ReactMarkdown, { type Components } from "react-markdown";
import remarkGfm from "remark-gfm";
import { cn } from "@/lib/utils";
import { ActionCard } from "./action-card";
import type { ChatItem, Message, ProposalEvent } from "./chat-provider";

const MARKDOWN_COMPONENTS: Components = {
  p: ({ children }) => <p className="mb-2 last:mb-0">{children}</p>,
  ul: ({ children }) => (
    <ul className="mb-2 last:mb-0 pl-4 space-y-0.5 list-disc">{children}</ul>
  ),
  ol: ({ children }) => (
    <ol className="mb-2 last:mb-0 pl-4 space-y-0.5 list-decimal">{children}</ol>
  ),
  li: ({ children }) => <li className="leading-snug">{children}</li>,
  strong: ({ children }) => <strong className="font-semibold">{children}</strong>,
  h3: ({ children }) => <p className="font-semibold mt-2 mb-1 first:mt-0">{children}</p>,
  h4: ({ children }) => <p className="font-medium mt-2 mb-0.5 first:mt-0">{children}</p>,
  code: ({ children }) => (
    <code className="font-mono text-xs bg-muted rounded px-1 py-0.5">{children}</code>
  ),
  hr: () => <hr className="my-2 border-border/60" />,
  table: ({ children }) => (
    <div className="overflow-x-auto my-2">
      <table className="w-full text-xs border-collapse">{children}</table>
    </div>
  ),
  th: ({ children }) => (
    <th className="border border-border/40 px-2 py-1 text-left font-semibold bg-muted/30 font-mono tabular-nums whitespace-nowrap">
      {children}
    </th>
  ),
  td: ({ children }) => (
    <td className="border border-border/40 px-2 py-1 font-mono tabular-nums whitespace-nowrap">
      {children}
    </td>
  ),
};

function isProposal(item: ChatItem): item is ProposalEvent {
  return "type" in item && (item as ProposalEvent).type === "proposal";
}

function TypingDots({ dotClassName }: { dotClassName: string }) {
  const dot = cn("size-1.5 rounded-full animate-bounce", dotClassName);
  return (
    <span className="flex gap-1 items-center h-4">
      <span className={cn(dot, "[animation-delay:0ms]")} />
      <span className={cn(dot, "[animation-delay:150ms]")} />
      <span className={cn(dot, "[animation-delay:300ms]")} />
    </span>
  );
}

function MessageContent({ message }: { message: Message }) {
  if (!message.content && !message.image) return <TypingDots dotClassName="bg-current" />;
  if (message.role === "assistant") {
    return (
      <ReactMarkdown remarkPlugins={[remarkGfm]} components={MARKDOWN_COMPONENTS}>
        {message.content}
      </ReactMarkdown>
    );
  }
  return (
    <>
      {message.image && (
        <Image
          src={message.image}
          alt="Image you sent"
          width={240}
          height={240}
          unoptimized
          className={cn("h-auto max-h-60 w-auto rounded-lg", message.content && "mb-2")}
        />
      )}
      {message.content}
    </>
  );
}

function MessageBubble({ message }: { message: Message }) {
  const isUser = message.role === "user";
  return (
    <div className={cn("flex", isUser ? "justify-end" : "justify-start")}>
      <div
        className={cn(
          "max-w-[80%] rounded-2xl px-3.5 py-2.5 text-sm",
          isUser
            ? "bg-primary text-primary-foreground rounded-br-sm"
            : "bg-muted text-foreground rounded-bl-sm",
        )}
      >
        <MessageContent message={message} />
      </div>
    </div>
  );
}

function EmptyChat() {
  return (
    <div className="flex flex-1 items-center justify-center p-6">
      <div className="text-center space-y-2 max-w-xs">
        <p className="text-sm font-medium">Your financial advisor</p>
        <p className="text-xs text-muted-foreground">
          Ask anything about your spending, loans, or whether a purchase
          makes sense right now.
        </p>
      </div>
    </div>
  );
}

/**
 * Keeps the last message in view when the scroll area changes height (the
 * keyboard opening), if it was in view before.
 */
function useStickToEnd(areaRef: RefObject<HTMLDivElement | null>, hasItems: boolean) {
  useEffect(() => {
    const area = areaRef.current;
    if (!area || !hasItems || typeof ResizeObserver === "undefined") return; // jsdom has none
    let isAtEnd = true;
    const onScroll = () => {
      isAtEnd = area.scrollHeight - area.clientHeight - area.scrollTop < 24;
    };
    const observer = new ResizeObserver(() => {
      if (isAtEnd) area.scrollTop = area.scrollHeight;
    });
    onScroll();
    area.addEventListener("scroll", onScroll);
    observer.observe(area);
    return () => {
      area.removeEventListener("scroll", onScroll);
      observer.disconnect();
    };
  }, [areaRef, hasItems]);
}

/** The conversation and its only scroll area. `header` scrolls with the messages. */
export function ChatMessages({
  items,
  isLoading,
  header,
  className,
  contentClassName,
}: {
  items: ChatItem[];
  isLoading: boolean;
  header?: ReactNode;
  className?: string;
  contentClassName?: string;
}) {
  const areaRef = useRef<HTMLDivElement>(null);
  const bottomRef = useRef<HTMLDivElement>(null);
  useStickToEnd(areaRef, items.length > 0);

  const hasScrolled = useRef(false);

  const newestItem = items.at(-1);

  // The stored conversation opens at its end, before it is painted; only what
  // comes later glides in. Answering an older card leaves the scroll where it is.
  useLayoutEffect(() => {
    if (!bottomRef.current) return;
    bottomRef.current.scrollIntoView({ behavior: hasScrolled.current ? "smooth" : "instant" });
    hasScrolled.current = true;
  }, [newestItem]);

  const scrollArea = cn("flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto overscroll-contain p-4", className);

  if (items.length === 0) {
    return (
      <div className={scrollArea}>
        {header}
        <EmptyChat />
      </div>
    );
  }

  const lastItem = items[items.length - 1];
  const isWaitingForReply = isLoading && !isProposal(lastItem) && lastItem.role === "user";

  return (
    <div ref={areaRef} className={scrollArea}>
      {header}
      <div className={cn("space-y-4", contentClassName)}>
        {items.map((item) =>
          isProposal(item) ? (
            <div key={item.id} className="flex justify-start">
              <div className="w-full max-w-[92%]">
                <ActionCard proposal={item} />
              </div>
            </div>
          ) : (
            <MessageBubble key={item.id} message={item} />
          ),
        )}

        {isWaitingForReply && (
          <div className="flex justify-start">
            <div className="bg-muted rounded-2xl rounded-bl-sm px-3.5 py-2.5">
              <TypingDots dotClassName="bg-muted-foreground" />
            </div>
          </div>
        )}

        <div ref={bottomRef} />
      </div>
    </div>
  );
}
