import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { PageHead } from "@/components/facilitator/shell";
import { MaterialEditor } from "@/components/facilitator/teaching-editor";
import { Button } from "@/components/ui/button";
import { teachingMaterialQuery } from "@/lib/facilitator/teaching-api";

export const Route = createFileRoute("/_authenticated/facilitator/teaching/$materialId")({
  validateSearch: (search: Record<string, unknown>): { publish?: boolean } =>
    search["publish"] ? { publish: true } : {},
  component: MaterialPage,
});

function MaterialPage() {
  const { materialId } = Route.useParams();
  const search = Route.useSearch();
  const qc = useQueryClient();
  const materialQuery = useQuery(teachingMaterialQuery(materialId));

  if (materialQuery.isLoading) {
    return (
      <div className="fac-loading" role="status">
        Loading…
      </div>
    );
  }
  if (materialQuery.isError || !materialQuery.data) {
    return (
      <PageHead
        title="Material not found"
        text="This teaching material does not exist or was prepared by another facilitator."
      >
        <Button asChild variant="outline">
          <Link to="/facilitator/teaching">Back to teaching materials</Link>
        </Button>
      </PageHead>
    );
  }

  const material = materialQuery.data;
  return (
    <>
      <Link to="/facilitator/teaching" className="text-sm font-bold text-primary">
        Back to teaching materials
      </Link>
      <PageHead
        title={material.title}
        text="Preview and edit this material, then publish it to the groups you manage."
      />
      <MaterialEditor
        key={`${material.id}-${material.updatedAt}`}
        initial={{
          title: material.title,
          topic: material.topic,
          audience: material.audience,
          durationMinutes: material.durationMinutes,
          language: material.language,
          cropId: material.crop?.id ?? null,
          sections: material.sections,
        }}
        material={material}
        startPublishing={!!search.publish}
        onSaved={async () => {
          await qc.invalidateQueries({ queryKey: ["teaching-materials"] });
          await materialQuery.refetch();
        }}
      />
    </>
  );
}
