import { useState } from "react";
import { useMutation } from "@tanstack/react-query";
import { Loader2, AtSign, Mail, Smartphone } from "lucide-react";
import { toast } from "sonner";
import { updateProfile, findUserByUsername, uploadToCloudinary } from "@/lib/api";
import { supabase } from "@/lib/supabase";
import { useRef } from "react";
import type { Profile } from "@/lib/app-types";
import { getInitials, getCleanErrorMessage } from "@/lib/utils";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

export function ProfileForm({
  userId,
  email,
  existing,
  onDone,
  onCancel,
  showAvatar = false,
  showEmailField = false,
  hideSignedInText = false,
  submitLabel = "Save changes",
}: {
  userId: string;
  email: string;
  existing: Profile;
  onDone: () => void;
  onCancel?: () => void;
  showAvatar?: boolean;
  showEmailField?: boolean;
  hideSignedInText?: boolean;
  submitLabel?: string;
}) {
  const [username, setUsername] = useState(existing.username ?? "");
  const [fullName, setFullName] = useState(existing.full_name ?? "");
  const [upiId, setUpiId] = useState(existing.upi_id ?? "");
  const [avatarUrl, setAvatarUrl] = useState(existing.avatar_url ?? "");
  const [isUploading, setIsUploading] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      setIsUploading(true);
      const url = await uploadToCloudinary(file, "splity/profiles");
      setAvatarUrl(url);
      toast.success("Avatar uploaded successfully");
    } catch (err: unknown) {
      toast.error(getCleanErrorMessage(err));
    } finally {
      setIsUploading(false);
    }
  };

  const mutation = useMutation({
    mutationFn: async () => {
      const cleanUsername = username.trim().toLowerCase();
      const cleanFullName = fullName.trim();
      const cleanUpiId = upiId.trim();
      if (!/^[a-z0-9_]{3,20}$/.test(cleanUsername)) {
        throw new Error("Username must be 3–20 chars: letters, numbers, underscores.");
      }
      if (!cleanUpiId.includes("@")) {
        throw new Error("Enter a valid UPI ID (e.g. name@bank).");
      }
      if (cleanUsername !== existing.username) {
        const taken = await findUserByUsername(cleanUsername);
        if (taken) throw new Error("That username is already taken.");
      }
      const profile = await updateProfile(userId, {
        username: cleanUsername,
        full_name: cleanFullName || null,
        upi_id: cleanUpiId,
        avatar_url: avatarUrl || null,
        email,
      });

      const { error } = await supabase.auth.updateUser({
        data: {
          full_name: cleanFullName || null,
          name: cleanFullName || null,
          display_name: cleanFullName || null,
          username: cleanUsername,
        },
      });
      if (error) throw error;

      return profile;
    },
    onSuccess: () => {
      toast.success("Profile updated!");
      onDone();
    },
    onError: (e: Error) => toast.error(getCleanErrorMessage(e)),
  });

  return (
    <form
      className="space-y-4"
      onSubmit={(e) => {
        e.preventDefault();
        mutation.mutate();
      }}
    >
      {showAvatar && (
        <div className="flex flex-col items-center gap-1.5 rounded-xl bg-secondary/45 px-4 py-3 text-center">
          <div
            className="relative cursor-pointer group"
            onClick={() => !isUploading && fileInputRef.current?.click()}
          >
            <Avatar
              className={`h-16 w-16 border border-border transition-opacity ${isUploading ? "opacity-50" : "group-hover:opacity-80"}`}
            >
              <AvatarImage src={avatarUrl || undefined} alt={fullName || email} />
              <AvatarFallback className="bg-card font-display text-lg text-primary">
                {getInitials(fullName, email)}
              </AvatarFallback>
            </Avatar>
            {isUploading && (
              <div className="absolute inset-0 flex items-center justify-center">
                <Loader2 className="h-6 w-6 animate-spin text-primary" />
              </div>
            )}
            <input
              type="file"
              accept="image/*"
              className="hidden"
              ref={fileInputRef}
              onChange={handleFileChange}
            />
          </div>
          <p className="text-[11px] text-muted-foreground">Avatar (Tap to change)</p>
        </div>
      )}
      <div className="space-y-1.5">
        <Label>Full name (optional)</Label>
        <Input
          value={fullName}
          onChange={(e) => setFullName(e.target.value)}
          placeholder="Jane Doe"
        />
      </div>
      <div className="space-y-1.5">
        <Label>Username</Label>
        <div className="relative">
          <AtSign className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            className="pl-9"
            value={username}
            onChange={(e) => setUsername(e.target.value)}
            placeholder="janedoe"
            required
          />
        </div>
      </div>
      <div className="space-y-1.5">
        <Label>UPI ID</Label>
        <div className="relative">
          <Smartphone className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            className="pl-9"
            value={upiId}
            onChange={(e) => setUpiId(e.target.value)}
            placeholder="jane@okaxis"
            required
          />
        </div>
      </div>
      {showEmailField && (
        <div className="space-y-1.5">
          <Label>Email</Label>
          <div className="relative">
            <Mail className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
            <Input className="pl-9" value={email} readOnly aria-readonly />
          </div>
        </div>
      )}
      <div className="flex flex-col-reverse gap-2 pt-1 sm:flex-row sm:justify-end">
        {onCancel && (
          <Button
            type="button"
            variant="outline"
            className="w-full sm:w-auto"
            onClick={onCancel}
            disabled={mutation.isPending}
          >
            Cancel
          </Button>
        )}
        <Button type="submit" className="w-full sm:w-auto" disabled={mutation.isPending}>
          {mutation.isPending && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
          {submitLabel}
        </Button>
      </div>
      {!hideSignedInText && (
        <p className="text-center text-xs text-muted-foreground">Signed in as {email}</p>
      )}
    </form>
  );
}
