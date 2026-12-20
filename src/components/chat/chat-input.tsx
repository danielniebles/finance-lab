"use client";

import { useState, useRef, type ClipboardEvent, type KeyboardEvent } from "react";
import Image from "next/image";
import { AttachImageIcon, CloseIcon, SendIcon, UndoIcon } from "@/lib/icons";
import { Button } from "@/components/ui/button";
import { CHAT_IMAGE_TYPES, readChatImage } from "@/lib/chat-image";

function useImageAttachment() {
  const [image, setImage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function attach(file: Blob) {
    setError(null);
    try {
      setImage(await readChatImage(file));
    } catch {
      setError("Couldn't read that image. Try a JPEG or PNG.");
    }
  }

  return { image, error, attach, clear: () => setImage(null) };
}

function ImagePreview({ image, onRemove }: { image: string; onRemove: () => void }) {
  return (
    <div className="relative mx-3 mt-3 w-fit">
      <Image
        src={image}
        alt="Attached image"
        width={160}
        height={80}
        unoptimized
        className="h-20 w-auto max-w-40 rounded-lg border border-border object-cover"
      />
      <Button
        variant="secondary"
        size="icon"
        className="absolute -top-2 -right-2 size-6 rounded-full border border-border"
        onClick={onRemove}
        aria-label="Remove image"
      >
        <CloseIcon className="size-3.5" />
      </Button>
    </div>
  );
}

function AttachButton({ onFile, disabled }: { onFile: (file: File) => void; disabled: boolean }) {
  const fileRef = useRef<HTMLInputElement>(null);

  return (
    <>
      <input
        ref={fileRef}
        type="file"
        accept={CHAT_IMAGE_TYPES.join(",")}
        className="hidden"
        aria-label="Image file"
        onChange={(e) => {
          const file = e.target.files?.[0];
          if (file) onFile(file);
          e.target.value = ""; // so the same file can be picked again
        }}
      />
      <Button
        variant="ghost"
        size="icon"
        className="size-8 shrink-0 text-muted-foreground"
        onClick={() => fileRef.current?.click()}
        disabled={disabled}
        aria-label="Attach image"
      >
        <AttachImageIcon className="size-5" />
      </Button>
    </>
  );
}

export function ChatInput({
  onSend,
  disabled,
  hasHistory = false,
  onUndo,
}: {
  onSend: (content: string, image?: string) => void;
  disabled: boolean;
  hasHistory?: boolean;
  onUndo?: () => void;
}) {
  const [value, setValue] = useState("");
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const { image, error, attach, clear } = useImageAttachment();
  const canSend = !disabled && (value.trim() !== "" || image !== null);

  function handleSend() {
    if (!canSend) return;
    onSend(value.trim(), image ?? undefined);
    setValue("");
    clear();
    if (textareaRef.current) {
      textareaRef.current.style.height = "auto";
    }
  }

  function handleKeyDown(e: KeyboardEvent<HTMLTextAreaElement>) {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      handleSend();
    }
  }

  function handlePaste(e: ClipboardEvent<HTMLTextAreaElement>) {
    const file = [...e.clipboardData.files].find((f) => f.type.startsWith("image/"));
    if (!file) return;
    e.preventDefault();
    void attach(file);
  }

  function handleInput() {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${Math.min(el.scrollHeight, 120)}px`;
  }

  return (
    <div>
      {hasHistory && onUndo && (
        <div className="flex justify-start px-3 pt-2 in-data-keyboard:hidden">
          <Button
            variant="ghost"
            size="sm"
            className="h-6 gap-1.5 px-2 text-xs text-muted-foreground hover:text-foreground"
            onClick={onUndo}
            disabled={disabled}
            aria-label="Undo last action"
          >
            <UndoIcon className="size-3.5" aria-hidden="true" />
            Undo last
          </Button>
        </div>
      )}
      {image && <ImagePreview image={image} onRemove={clear} />}
      {error && <p role="alert" className="px-3 pt-2 text-xs text-destructive">{error}</p>}
      <div className="flex items-end gap-2 p-3">
        <AttachButton onFile={attach} disabled={disabled} />
        <textarea
          ref={textareaRef}
          value={value}
          onChange={(e) => setValue(e.target.value)}
          onKeyDown={handleKeyDown}
          onPaste={handlePaste}
          onInput={handleInput}
          placeholder="Ask about your finances…"
          rows={1}
          // 16px on phones: iOS zooms the page into any smaller field.
          className="flex-1 resize-none bg-transparent py-1 text-base leading-6 outline-none placeholder:text-muted-foreground min-h-8 max-h-30 md:text-sm md:leading-6"
          disabled={disabled}
        />
        <Button
          size="icon"
          className="size-8 shrink-0"
          onClick={handleSend}
          disabled={!canSend}
          aria-label="Send"
        >
          <SendIcon className="size-5" />
        </Button>
      </div>
    </div>
  );
}
