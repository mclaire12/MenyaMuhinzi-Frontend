import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { LearningFeedback } from "@/components/learning-ui";
import { Button } from "@/components/ui/button";
import { teachingMaterialQuery } from "@/lib/facilitator/teaching-api";

export const Route = createFileRoute("/_authenticated/group-materials/$materialId")({
  component: GroupMaterialPage,
});

function GroupMaterialPage() {
  const { materialId } = Route.useParams();
  const materialQuery = useQuery(teachingMaterialQuery(materialId));

  if (materialQuery.isLoading) {
    return (
      <div className="page-width py-10" role="status">
        Birimo gufunguka…
      </div>
    );
  }
  if (materialQuery.isError || !materialQuery.data) {
    return (
      <div className="page-width py-10">
        <LearningFeedback
          title="Inyigisho ntabwo iboneka"
          text="Iyi nyigisho ntabwo yasohotse mu matsinda yawe, cyangwa ntabwo ihari."
        />
        <Button asChild className="mt-4" variant="outline">
          <Link to="/dashboard">Subira</Link>
        </Button>
      </div>
    );
  }

  const material = materialQuery.data;
  if (material.status !== "PUBLISHED") {
    return (
      <div className="page-width py-10">
        <LearningFeedback
          title="Inyigisho ntabwo yasohotse"
          text="Tegereza umufashamyumvire asohore iyi nyigisho mu itsinda ryawe."
        />
      </div>
    );
  }

  return (
    <div className="page-width farmer-page">
      <p className="eyebrow mb-2">INYIGISHO Y'ITSINDA</p>
      <h1 className="text-3xl">{material.title}</h1>
      <p className="mt-2 text-muted-foreground">
        {material.topic}
        {material.groups.length
          ? ` · ${material.groups.map((group) => group.name).join(", ")}`
          : ""}
      </p>
      <ul className="mt-8 space-y-4">
        {material.sections.map((section) => (
          <li key={section.id} className="rounded-xl border p-5">
            <h2 className="text-xl font-bold">{section.title}</h2>
            <p className="mt-2 whitespace-pre-line text-sm leading-relaxed">{section.body}</p>
          </li>
        ))}
      </ul>
    </div>
  );
}
