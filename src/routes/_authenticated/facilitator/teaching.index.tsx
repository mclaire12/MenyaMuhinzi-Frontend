import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { LoaderCircle, MoreHorizontal, Sparkles } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { PageHead, useFacilitator } from "@/components/facilitator/shell";
import {
  audienceLabels,
  MaterialEditor,
  materialStatusLabels,
} from "@/components/facilitator/teaching-editor";
import { ConfirmDialog, formatDate } from "@/components/facilitator/ui";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { sessionErrorMessage, sessionGetAll } from "@/lib/api/session-api";
import type { CropSummary } from "@/lib/admin/backend-groups";
import {
  archiveTeachingMaterial,
  generateTeaching,
  myTeachingMaterialsQuery,
  restoreTeachingMaterial,
  type TeachingDraft,
  type TeachingMaterial,
} from "@/lib/facilitator/teaching-api";

export const Route = createFileRoute("/_authenticated/facilitator/teaching/")({
  component: TeachingPage,
});

function TeachingPage() {
  const { facilitator } = useFacilitator();
  const navigate = useNavigate();
  const [draft, setDraft] = useState<(TeachingDraft & { title: string }) | null>(null);
  const [creating, setCreating] = useState(false);
  if (draft) {
    return (
      <>
        <PageHead
          title="Review generated material"
          text="Preview, edit or regenerate sections, then save it as a draft. Nothing is published automatically."
        />
        <MaterialEditor
          initial={draft}
          onDiscard={() => setDraft(null)}
          onSaved={(id) =>
            navigate({ to: "/facilitator/teaching/$materialId", params: { materialId: id } })
          }
        />
      </>
    );
  }
  return (
    <>
      <PageHead
        title="Generate Teaching Materials"
        text="Prepare a practical package for an in-person training session with your farmer groups."
      >
        <Button onClick={() => setCreating(true)}>
          <Sparkles aria-hidden />
          Generate teaching material
        </Button>
      </PageHead>
      <Dialog open={creating} onOpenChange={setCreating}>
        <DialogContent className="max-h-[85vh] max-w-2xl overflow-y-auto">
          <DialogHeader>
            <DialogTitle>New teaching material</DialogTitle>
            <DialogDescription>
              Describe the session. The generator writes a practical outline (no external AI doses).
            </DialogDescription>
          </DialogHeader>
          <GenerateForm
            language={facilitator.language === "en" ? "en" : "rw"}
            onGenerated={(next) => {
              setDraft(next);
              setCreating(false);
            }}
          />
        </DialogContent>
      </Dialog>
      <SavedMaterials />
    </>
  );
}

function GenerateForm({
  language,
  onGenerated,
}: {
  language: "rw" | "en";
  onGenerated: (draft: TeachingDraft & { title: string }) => void;
}) {
  const cropsQuery = useQuery({
    queryKey: ["crops-for-teaching"],
    queryFn: () => sessionGetAll<CropSummary>("crops"),
  });
  const [topic, setTopic] = useState("");
  const [cropId, setCropId] = useState("");
  const [audience, setAudience] = useState("beginner");
  const [durationMinutes, setDurationMinutes] = useState(90);
  const [lang, setLang] = useState<"rw" | "en">(language);
  const [objectives, setObjectives] = useState("");
  const [instructions, setInstructions] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const crops = cropsQuery.data ?? [];

  async function submit() {
    if (topic.trim().length < 5) {
      setError("Describe the teaching topic in at least 5 characters.");
      return;
    }
    if (durationMinutes < 30 || durationMinutes > 480) {
      setError("Training duration must be between 30 and 480 minutes.");
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const draft = await generateTeaching({
        topic: topic.trim(),
        durationMinutes,
        audience,
        language: lang,
        ...(cropId ? { cropId } : {}),
        ...(objectives.trim() ? { objectives: objectives.trim() } : {}),
        ...(instructions.trim() ? { instructions: instructions.trim() } : {}),
      });
      onGenerated(draft);
      toast.success("Teaching material generated. Review it before saving.");
    } catch (failure) {
      toast.error(sessionErrorMessage(failure, "Generation failed. Try again."));
    } finally {
      setBusy(false);
    }
  }

  return (
    <form
      className="admin-form"
      noValidate
      onSubmit={(event) => {
        event.preventDefault();
        void submit();
      }}
    >
      <fieldset disabled={busy} className="admin-form">
        <label>
          Teaching topic or title
          <textarea
            rows={2}
            value={topic}
            onChange={(event) => {
              setTopic(event.target.value);
              setError(null);
            }}
          />
          {error && (
            <span className="fac-field-error" role="alert">
              {error}
            </span>
          )}
        </label>
        <div className="fac-row">
          <label>
            Crop
            <select value={cropId} onChange={(event) => setCropId(event.target.value)}>
              <option value="">Any / general</option>
              {crops.map((crop) => (
                <option key={crop.id} value={crop.id}>
                  {crop.nameEn} ({crop.nameRw})
                </option>
              ))}
            </select>
          </label>
          <label>
            Target audience
            <select value={audience} onChange={(event) => setAudience(event.target.value)}>
              {Object.entries(audienceLabels).map(([key, label]) => (
                <option key={key} value={key}>
                  {label}
                </option>
              ))}
            </select>
          </label>
          <label>
            Training duration (minutes)
            <input
              type="number"
              min={30}
              max={480}
              step={15}
              value={durationMinutes}
              onChange={(event) => setDurationMinutes(Number(event.target.value))}
            />
          </label>
          <label>
            Language
            <select value={lang} onChange={(event) => setLang(event.target.value as "rw" | "en")}>
              <option value="rw">Kinyarwanda</option>
              <option value="en">English</option>
            </select>
          </label>
        </div>
        <label>
          Training objectives
          <textarea rows={3} value={objectives} onChange={(event) => setObjectives(event.target.value)} />
        </label>
        <label>
          Additional instructions (optional)
          <textarea
            rows={2}
            value={instructions}
            onChange={(event) => setInstructions(event.target.value)}
          />
        </label>
      </fieldset>
      <div className="admin-actions">
        <Button type="submit" disabled={busy}>
          {busy ? <LoaderCircle className="animate-spin" aria-hidden /> : <Sparkles aria-hidden />}
          {busy ? "Generating…" : "Generate material"}
        </Button>
      </div>
    </form>
  );
}

function MaterialActions({
  material,
  onArchive,
  onRestore,
}: {
  material: TeachingMaterial;
  onArchive: () => void;
  onRestore: () => void;
}) {
  const [confirm, setConfirm] = useState(false);
  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button size="icon-sm" variant="ghost" aria-label={`Actions for ${material.title}`}>
            <MoreHorizontal aria-hidden />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end">
          <DropdownMenuItem asChild>
            <Link to="/facilitator/teaching/$materialId" params={{ materialId: material.id }}>
              {material.status === "DRAFT" ? "Continue editing" : "View"}
            </Link>
          </DropdownMenuItem>
          {material.status !== "ARCHIVED" && (
            <DropdownMenuItem asChild>
              <Link
                to="/facilitator/teaching/$materialId"
                params={{ materialId: material.id }}
                search={{ publish: true }}
              >
                Publish
              </Link>
            </DropdownMenuItem>
          )}
          {material.status !== "ARCHIVED" ? (
            <DropdownMenuItem onSelect={() => setConfirm(true)}>Archive</DropdownMenuItem>
          ) : (
            <DropdownMenuItem onSelect={onRestore}>Restore</DropdownMenuItem>
          )}
        </DropdownMenuContent>
      </DropdownMenu>
      <ConfirmDialog
        open={confirm}
        onOpenChange={setConfirm}
        title="Archive this material?"
        confirmLabel="Archive"
        text="It is hidden from group members and from your active list. You can restore it."
        onConfirm={onArchive}
      />
    </>
  );
}

function SavedMaterials() {
  const qc = useQueryClient();
  const [query, setQuery] = useState("");
  const [status, setStatus] = useState<TeachingMaterial["status"] | "active">("active");
  const materialsQuery = useQuery(myTeachingMaterialsQuery());
  const rows = materialsQuery.data ?? [];

  if (materialsQuery.isLoading) {
    return (
      <div className="fac-loading" role="status">
        Loading…
      </div>
    );
  }
  if (materialsQuery.isError) {
    return (
      <div className="fac-error" role="alert">
        Could not load teaching materials.{" "}
        <Button size="sm" variant="outline" onClick={() => materialsQuery.refetch()}>
          Try again
        </Button>
      </div>
    );
  }

  const text = query.trim().toLowerCase();
  const visible = rows.filter(
    (material) =>
      (status === "active" ? material.status !== "ARCHIVED" : material.status === status) &&
      (!text || `${material.title} ${material.topic}`.toLowerCase().includes(text)),
  );

  return (
    <section>
      <h2 className="mb-2 text-xl">Saved teaching materials</h2>
      <div className="admin-filters">
        <input
          aria-label="Search materials"
          placeholder="Search title or topic"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
        />
        <select
          aria-label="Status"
          value={status}
          onChange={(event) => setStatus(event.target.value as typeof status)}
        >
          <option value="active">Drafts and published</option>
          <option value="DRAFT">Drafts</option>
          <option value="PUBLISHED">Published</option>
          <option value="ARCHIVED">Archived</option>
        </select>
      </div>
      {!rows.length ? (
        <p className="fac-empty">No saved materials yet. Generate one and save it as a draft.</p>
      ) : !visible.length ? (
        <p className="fac-empty">No materials match these filters.</p>
      ) : (
        <div className="staff-table">
          <table className="w-full text-sm">
            <thead>
              <tr>
                <th>Material</th>
                <th>Crop</th>
                <th>Status</th>
                <th>Groups</th>
                <th>Updated</th>
                <th className="col-actions">Actions</th>
              </tr>
            </thead>
            <tbody>
              {visible.map((material) => (
                <tr key={material.id}>
                  <td className="max-w-xs">
                    <Link
                      className="font-bold"
                      to="/facilitator/teaching/$materialId"
                      params={{ materialId: material.id }}
                    >
                      {material.title}
                    </Link>
                    <small className="block text-muted-foreground">
                      {audienceLabels[material.audience] ?? material.audience} ·{" "}
                      {material.durationMinutes} min · {material.sections.length} sections
                    </small>
                  </td>
                  <td>{material.crop?.nameRw ?? "—"}</td>
                  <td>
                    <span className="status-pill" data-status={material.status.toLowerCase()}>
                      {materialStatusLabels[material.status]}
                    </span>
                  </td>
                  <td>
                    {material.groups.length
                      ? material.groups.map((group) => group.name).join(", ")
                      : "—"}
                  </td>
                  <td>{formatDate(material.updatedAt)}</td>
                  <td className="col-actions">
                    <MaterialActions
                      material={material}
                      onArchive={() => {
                        void archiveTeachingMaterial(material.id)
                          .then(async () => {
                            toast.success("Material archived.");
                            await qc.invalidateQueries({ queryKey: ["teaching-materials"] });
                          })
                          .catch((error) =>
                            toast.error(sessionErrorMessage(error, "Archive failed.")),
                          );
                      }}
                      onRestore={() => {
                        void restoreTeachingMaterial(material.id)
                          .then(async () => {
                            toast.success("Material restored.");
                            await qc.invalidateQueries({ queryKey: ["teaching-materials"] });
                          })
                          .catch((error) =>
                            toast.error(sessionErrorMessage(error, "Restore failed.")),
                          );
                      }}
                    />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
