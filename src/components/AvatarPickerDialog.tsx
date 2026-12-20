import { useEffect, useState } from "react";
import { ImagePlus, Shuffle, Check } from "lucide-react";
import { toast } from "sonner";
import { uploadToCloudinary } from "@/lib/api";
import { cn } from "@/lib/utils";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";

const groupArt = [
  "home",
  "travel",
  "coffee",
  "study",
  "work",
  "food",
  "flight",
  "gaming",
  "holiday",
];
const emojiLabels = [
  "Grinning",
  "Cool",
  "Celebration",
  "Fox",
  "Panda",
  "Frog",
  "Tiger",
  "Bear",
  "Koala",
  "Lion",
  "Octopus",
  "Unicorn",
  "Rocket",
  "Earth",
  "Palm",
  "House",
  "Coffee",
  "Pizza",
  "Gaming",
  "Graduation",
  "Flight",
  "Work",
  "Art",
  "Fire",
  "Star",
  "Heart",
  "Moon",
  "Lightning",
  "Clover",
  "Music",
];
const logos = Array.from({ length: 12 }, (_, i) => ({
  url: `/avatars/logos/logo-${i}.svg`,
  label: `Abstract logo ${i + 1}`,
}));
const emojis = emojiLabels.map((label, i) => ({ url: `/avatars/emoji/emoji-${i}.svg`, label }));
const illustrations = groupArt.map((label) => ({ url: `/avatars/groups/${label}.webp`, label }));

export function randomGroupAvatar() {
  return illustrations[Math.floor(Math.random() * illustrations.length)].url;
}

export function defaultGroupAvatar(seed: string) {
  let hash = 0;
  for (const char of seed) hash = (hash * 31 + char.charCodeAt(0)) >>> 0;
  return illustrations[hash % illustrations.length].url;
}

export function defaultLogo(seed: string) {
  let hash = 0;
  for (const char of seed) hash = (hash * 31 + char.charCodeAt(0)) >>> 0;
  return logos[hash % logos.length].url;
}

export function AvatarPickerDialog({
  open,
  onOpenChange,
  kind,
  value,
  onSave,
  allowRemove = true,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  kind: "profile" | "group";
  value?: string | null;
  onSave: (url: string | null) => void | Promise<void>;
  allowRemove?: boolean;
}) {
  const [tab, setTab] = useState<"art" | "logos" | "emoji" | "upload">("art");
  const [selected, setSelected] = useState<string | null>(value ?? null);
  const [file, setFile] = useState<File | null>(null);
  const [preview, setPreview] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (open) {
      setSelected(value ?? null);
      setFile(null);
      setTab("art");
    }
  }, [open, value]);
  useEffect(() => {
    if (!file) {
      setPreview(null);
      return;
    }
    const url = URL.createObjectURL(file);
    setPreview(url);
    return () => URL.revokeObjectURL(url);
  }, [file]);

  const options =
    tab === "emoji" ? emojis : tab === "logos" ? logos : kind === "group" ? illustrations : logos;
  const save = async (remove = false) => {
    setBusy(true);
    try {
      const url = remove
        ? null
        : tab === "upload" && file
          ? await uploadToCloudinary(file, kind === "group" ? "splity/groups" : "avatars")
          : selected;
      if (!remove && !url) return;
      await onSave(url);
      onOpenChange(false);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Could not update avatar");
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={(o) => !busy && onOpenChange(o)}>
      <DialogContent className="max-w-md gap-4 overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Choose {kind === "group" ? "group" : "profile"} photo</DialogTitle>
          <DialogDescription>
            Select an illustration, emoji, logo or upload your own image.
          </DialogDescription>
        </DialogHeader>
        <div className="flex gap-1 rounded-full bg-secondary p-1">
          {(kind === "group"
            ? (["art", "logos", "emoji", "upload"] as const)
            : (["art", "emoji", "upload"] as const)
          ).map((t) => (
            <button
              key={t}
              type="button"
              aria-pressed={tab === t}
              onClick={() => setTab(t)}
              className={cn(
                "flex-1 rounded-full px-2 py-2 text-xs font-semibold",
                tab === t ? "bg-primary text-primary-foreground" : "text-muted-foreground",
              )}
            >
              {t === "art"
                ? kind === "group"
                  ? "Illustrations"
                  : "Logos"
                : t === "logos"
                  ? "Logos"
                  : t === "emoji"
                    ? "Emoji"
                    : "Upload"}
            </button>
          ))}
        </div>
        {tab === "upload" ? (
          <label className="flex cursor-pointer flex-col items-center gap-3 rounded-2xl border border-dashed border-border p-5 text-sm text-muted-foreground">
            {preview ? (
              <img
                src={preview}
                alt="Selected photo preview"
                className="h-24 w-24 rounded-2xl object-cover"
              />
            ) : (
              <ImagePlus size={28} />
            )}
            <span>Choose an image, up to 5 MB</span>
            <input
              type="file"
              accept="image/*"
              className="sr-only"
              onChange={(e) => {
                const next = e.target.files?.[0];
                if (!next) return;
                if (!next.type.startsWith("image/") || next.size > 5 * 1024 * 1024) {
                  toast.error("Choose an image under 5 MB");
                  e.target.value = "";
                  return;
                }
                setFile(next);
              }}
            />
          </label>
        ) : (
          <>
            <div className="grid max-h-60 grid-cols-4 gap-2 overflow-y-auto p-1 sm:grid-cols-5">
              {options.map((option) => (
                <button
                  key={option.url}
                  type="button"
                  aria-label={option.label}
                  aria-pressed={selected === option.url}
                  onClick={() => setSelected(option.url)}
                  className={cn(
                    "relative aspect-square overflow-hidden rounded-2xl border-2",
                    selected === option.url
                      ? "border-primary"
                      : "border-transparent hover:border-border",
                  )}
                >
                  <img src={option.url} alt="" className="h-full w-full object-cover" />
                  {selected === option.url && (
                    <span className="absolute right-1 top-1 rounded-full bg-primary p-0.5 text-primary-foreground">
                      <Check size={12} />
                    </span>
                  )}
                </button>
              ))}
            </div>
            <button
              type="button"
              className="flex items-center gap-2 self-start text-sm font-semibold text-primary"
              onClick={() => setSelected(options[Math.floor(Math.random() * options.length)].url)}
            >
              <Shuffle size={16} /> Random choice
            </button>
          </>
        )}
        <div className="flex flex-wrap justify-end gap-2">
          {allowRemove && value && (
            <Button type="button" variant="ghost" disabled={busy} onClick={() => void save(true)}>
              Remove
            </Button>
          )}
          <Button
            type="button"
            disabled={busy || (tab === "upload" ? !file : !selected)}
            onClick={() => void save()}
          >
            {busy ? "Saving…" : "Save photo"}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
