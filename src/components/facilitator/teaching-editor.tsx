import { ArrowDown, ArrowUp, Eye, LoaderCircle, Pencil, Plus, RefreshCw, Send } from "lucide-react";
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { toast } from "sonner";
import { ConfirmButton, Empty, Panel } from "@/components/facilitator/ui";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { sessionErrorMessage, sessionGetAll } from "@/lib/api/session-api";
import {
  createTeachingMaterial,
  generateTeaching,
  publishTeachingMaterial,
  updateTeachingMaterial,
  type TeachingDraft,
  type TeachingMaterial,
  type TeachingSection,
} from "@/lib/facilitator/teaching-api";

export const audienceLabels: Record<string, string> = {
  beginner: "Beginner farmers",
  intermediate: "Intermediate farmers",
  advanced: "Advanced farmers",
};

export const materialStatusLabels: Record<TeachingMaterial["status"], string> = {
  DRAFT: "Draft",
  PUBLISHED: "Published",
  ARCHIVED: "Archived",
};

type EditorDraft = TeachingDraft & { title: string };

interface FacilitatorGroupRow {
  id: string;
  name: string;
}

export function MaterialEditor({
  initial,
  material,
  onSaved,
  onDiscard,
  startPublishing = false,
}: {
  initial: EditorDraft;
  material?: TeachingMaterial;
  onSaved: (id: string) => void;
  onDiscard?: () => void;
  startPublishing?: boolean;
}) {
  const [draft, setDraft] = useState<EditorDraft>(initial);
  const [mode, setMode] = useState<"edit" | "preview">("preview");
  const [busy, setBusy] = useState(false);
  const [publishing, setPublishing] = useState(startPublishing && !!material);
  const [selectedGroups, setSelectedGroups] = useState<string[]>(
    material?.groups.map((group) => group.id) ?? [],
  );
  const groupsQuery = useQuery({
    queryKey: ["facilitator-groups-for-publish"],
    queryFn: () => sessionGetAll<FacilitatorGroupRow>("facilitator/groups"),
  });
  const groups = groupsQuery.data ?? [];
  const archived = material?.status === "ARCHIVED";

  const setSection = (id: string, change: Partial<TeachingSection>) =>
    setDraft((current) => ({
      ...current,
      sections: current.sections.map((item) => (item.id === id ? { ...item, ...change } : item)),
    }));

  function move(index: number, by: number) {
    setDraft((current) => {
      const sections = [...current.sections];
      const [item] = sections.splice(index, 1);
      sections.splice(index + by, 0, item!);
      return { ...current, sections };
    });
  }

  function addSection() {
    const id = `custom-${Date.now().toString(36)}`;
    setDraft((current) => ({
      ...current,
      sections: [...current.sections, { id, kind: "custom", title: "Igice gishya", body: "" }],
    }));
    setMode("edit");
  }

  async function regenerateAll() {
    setBusy(true);
    try {
      const next = await generateTeaching({
        topic: draft.topic,
        durationMinutes: draft.durationMinutes,
        audience: draft.audience,
        language: draft.language,
        ...(draft.cropId ? { cropId: draft.cropId } : {}),
      });
      setDraft({ ...next, title: next.title });
      toast.success("A new version was generated. Review it before saving.");
    } catch (error) {
      toast.error(sessionErrorMessage(error, "Generation failed."));
    } finally {
      setBusy(false);
    }
  }

  async function save() {
    if (draft.title.trim().length < 5) {
      toast.error("The title needs at least 5 characters.");
      return;
    }
    if (!draft.sections.length) {
      toast.error("Keep at least one section.");
      return;
    }
    const empty = draft.sections.find((item) => !item.title.trim() || !item.body.trim());
    if (empty) {
      toast.error(`Complete the section “${empty.title || "untitled"}” or remove it.`);
      setMode("edit");
      return;
    }
    setBusy(true);
    try {
      if (material) {
        await updateTeachingMaterial(material.id, {
          title: draft.title.trim(),
          topic: draft.topic,
          audience: draft.audience,
          durationMinutes: draft.durationMinutes,
          language: draft.language,
          cropId: draft.cropId,
          sections: draft.sections,
        });
        toast.success("Changes saved.");
        onSaved(material.id);
      } else {
        const created = await createTeachingMaterial({
          title: draft.title.trim(),
          topic: draft.topic,
          audience: draft.audience,
          durationMinutes: draft.durationMinutes,
          language: draft.language,
          cropId: draft.cropId,
          sections: draft.sections,
        });
        toast.success("Saved as a draft. Publish it to groups when ready.");
        onSaved(created.id);
      }
    } catch (error) {
      toast.error(sessionErrorMessage(error, "Could not save the material."));
    } finally {
      setBusy(false);
    }
  }

  async function publish() {
    if (!material) return;
    if (!selectedGroups.length) {
      toast.error("Choose at least one group.");
      return;
    }
    setBusy(true);
    try {
      await publishTeachingMaterial(material.id, selectedGroups);
      toast.success("Published to selected groups.");
      setPublishing(false);
      onSaved(material.id);
    } catch (error) {
      toast.error(sessionErrorMessage(error, "Publish failed."));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="teach-layout">
      <div className="grid gap-3">
        <div className="admin-actions">
          <Button
            size="sm"
            variant={mode === "preview" ? "default" : "outline"}
            onClick={() => setMode("preview")}
          >
            <Eye aria-hidden />
            Preview
          </Button>
          <Button
            size="sm"
            variant={mode === "edit" ? "default" : "outline"}
            onClick={() => setMode("edit")}
            disabled={archived}
          >
            <Pencil aria-hidden />
            Edit
          </Button>
          <Button size="sm" variant="outline" disabled={busy || archived} onClick={() => void regenerateAll()}>
            {busy ? <LoaderCircle className="animate-spin" aria-hidden /> : <RefreshCw aria-hidden />}
            Regenerate
          </Button>
          {onDiscard && (
            <Button size="sm" variant="ghost" onClick={onDiscard}>
              Discard
            </Button>
          )}
          <Button size="sm" disabled={busy || archived} onClick={() => void save()}>
            Save draft
          </Button>
          {material && material.status !== "ARCHIVED" && (
            <Button size="sm" variant="outline" onClick={() => setPublishing(true)}>
              <Send aria-hidden />
              Publish
            </Button>
          )}
        </div>

        {mode === "edit" ? (
          <label className="admin-form">
            Title
            <input
              value={draft.title}
              onChange={(event) => setDraft({ ...draft, title: event.target.value })}
            />
          </label>
        ) : (
          <h2 className="text-2xl">{draft.title}</h2>
        )}
        <p className="text-sm text-muted-foreground">
          {audienceLabels[draft.audience] ?? draft.audience} · {draft.durationMinutes} min ·{" "}
          {draft.language === "en" ? "English" : "Kinyarwanda"}
        </p>

        <ul className="space-y-3">
          {draft.sections.map((section, index) => (
            <li key={section.id} className="rounded-xl border p-4">
              {mode === "edit" ? (
                <div className="admin-form">
                  <input
                    value={section.title}
                    onChange={(event) => setSection(section.id, { title: event.target.value })}
                  />
                  <textarea
                    rows={5}
                    value={section.body}
                    onChange={(event) => setSection(section.id, { body: event.target.value })}
                  />
                  <div className="admin-actions">
                    <Button
                      size="sm"
                      variant="outline"
                      disabled={index === 0}
                      onClick={() => move(index, -1)}
                    >
                      <ArrowUp aria-hidden />
                    </Button>
                    <Button
                      size="sm"
                      variant="outline"
                      disabled={index === draft.sections.length - 1}
                      onClick={() => move(index, 1)}
                    >
                      <ArrowDown aria-hidden />
                    </Button>
                    <ConfirmButton
                      label="Remove"
                      title="Remove this section?"
                      text="You can add a new section afterwards."
                      onConfirm={() =>
                        setDraft((current) => ({
                          ...current,
                          sections: current.sections.filter((item) => item.id !== section.id),
                        }))
                      }
                    />
                  </div>
                </div>
              ) : (
                <>
                  <h3 className="text-lg font-bold">{section.title}</h3>
                  <p className="mt-2 whitespace-pre-line text-sm leading-relaxed">{section.body}</p>
                </>
              )}
            </li>
          ))}
        </ul>
        {mode === "edit" && !archived && (
          <Button type="button" variant="outline" onClick={addSection}>
            <Plus aria-hidden />
            Add section
          </Button>
        )}
      </div>

      <Dialog open={publishing} onOpenChange={setPublishing}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Publish to groups</DialogTitle>
            <DialogDescription>
              Farmers in the selected groups will see this material. The previous group list is
              replaced.
            </DialogDescription>
          </DialogHeader>
          {groups.length === 0 ? (
            <Empty text="You have no active groups yet." />
          ) : (
            <ul className="space-y-2">
              {groups.map((group) => (
                <li key={group.id}>
                  <label className="flex items-center gap-2 text-sm">
                    <input
                      type="checkbox"
                      checked={selectedGroups.includes(group.id)}
                      onChange={(event) =>
                        setSelectedGroups((current) =>
                          event.target.checked
                            ? [...current, group.id]
                            : current.filter((id) => id !== group.id),
                        )
                      }
                    />
                    {group.name}
                  </label>
                </li>
              ))}
            </ul>
          )}
          <DialogFooter>
            <Button variant="outline" onClick={() => setPublishing(false)}>
              Cancel
            </Button>
            <Button disabled={busy} onClick={() => void publish()}>
              Publish
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Panel title="Tips">
        <p className="text-sm text-muted-foreground">
          Save a draft first, then publish to one or more of your groups. Archived materials stay
          hidden until restored.
        </p>
      </Panel>
    </div>
  );
}
