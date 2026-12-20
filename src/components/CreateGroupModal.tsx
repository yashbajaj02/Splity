import { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Loader2 } from "lucide-react";
import { toast } from "sonner";
import { createGroup } from "@/lib/api";
import { getCleanErrorMessage } from "@/lib/utils";
import { AvatarPickerDialog, randomGroupAvatar } from "@/components/AvatarPickerDialog";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogFooter,
} from "@/components/ui/dialog";

export function CreateGroupModal({
  userId,
  open,
  onOpenChange,
}: {
  userId: string;
  open: boolean;
  onOpenChange: (o: boolean) => void;
}) {
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [avatarUrl, setAvatarUrl] = useState(() => randomGroupAvatar());
  const [pickerOpen, setPickerOpen] = useState(false);
  const queryClient = useQueryClient();

  const mutation = useMutation({
    mutationFn: () =>
      createGroup(userId, name.trim(), description.trim() || null, avatarUrl || null),
    onSuccess: () => {
      toast.success("Group created!");
      queryClient.invalidateQueries({ queryKey: ["my-groups", userId] });
      onOpenChange(false);
      setName("");
      setDescription("");
      setAvatarUrl(randomGroupAvatar());
    },
    onError: (e: Error) => toast.error(getCleanErrorMessage(e)),
  });

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="p-0 gap-0 max-w-sm rounded-3xl overflow-hidden border-border shadow-xl">
        <DialogHeader className="px-6 py-4 border-b border-border">
          <DialogTitle className="font-display text-lg font-bold text-foreground">
            Create a group
          </DialogTitle>
        </DialogHeader>
        <form
          className="space-y-4 p-6"
          onSubmit={(e) => {
            e.preventDefault();
            if (!name.trim()) return;
            mutation.mutate();
          }}
        >
          <div className="flex flex-col items-center gap-2 pb-2">
            <Avatar className="h-16 w-16 rounded-2xl border border-border">
              <AvatarImage src={avatarUrl || undefined} alt="Group photo" />
              <AvatarFallback className="rounded-2xl bg-primary/10 text-primary">GP</AvatarFallback>
            </Avatar>
            <button
              type="button"
              onClick={() => setPickerOpen(true)}
              className="text-xs font-semibold text-primary"
            >
              Choose group photo
            </button>
          </div>
          <AvatarPickerDialog
            open={pickerOpen}
            onOpenChange={setPickerOpen}
            kind="group"
            value={avatarUrl}
            onSave={(url) => setAvatarUrl(url ?? "")}
          />
          <div className="space-y-1.5">
            <Label className="text-xs font-semibold text-muted-foreground">Group name</Label>
            <Input
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Roommates, Goa Trip, Flat 4B..."
              className="rounded-xl border-border focus-visible:ring-emerald-500"
              required
            />
          </div>
          <div className="space-y-1.5">
            <Label className="text-xs font-semibold text-muted-foreground">
              Description (optional)
            </Label>
            <Textarea
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="What's this group for?"
              className="rounded-xl border-border focus-visible:ring-emerald-500 resize-none"
              rows={2}
            />
          </div>
          <DialogFooter className="pt-2">
            <Button
              type="submit"
              disabled={mutation.isPending}
              className="w-full rounded-xl bg-primary hover:bg-primary text-primary-foreground font-bold"
            >
              {mutation.isPending && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
              Create group
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
