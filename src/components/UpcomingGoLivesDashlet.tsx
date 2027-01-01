import { useMemo } from "react";
import { Calendar, Clock, AlertTriangle } from "lucide-react";
import { formatCrRupee, sumArrCrore } from "@/lib/arr";
import type { Project } from "@/data/projectsData";
import { useProjects } from "@/contexts/ProjectContext";
import { openProjectInNewTab } from "@/lib/open-project";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { GoLiveDate } from "./GoLiveDate";
import { projectStateColors, projectStateLabels } from "@/data/projectsData";
import type { ProjectState } from "@/data/projectsData";
import { Badge } from "@/components/ui/badge";

interface StatTileProps {
  icon: typeof Calendar;
  label: string;
  arr: number;
  count: number;
  tone: string;
}

const StatTile = ({ icon: Icon, label, arr, count, tone }: StatTileProps) => {
  const mrr = arr / 12;
  return (
    <div className={`flex flex-col gap-1 rounded-lg p-3 ${tone}`}>
      <div className="flex items-center gap-1.5 text-2xs font-medium opacity-80">
        <Icon className="h-3 w-3" />
        {label}
      </div>
      <p className="text-lg font-semibold leading-tight tabular-nums">{formatCrRupee(arr)}</p>
      <p className="text-2xs opacity-70">
        MRR {formatCrRupee(mrr)} · {count} project{count !== 1 ? "s" : ""}
      </p>
    </div>
  );
};

export const UpcomingGoLivesDashlet = ({
  projects: projectsOverride,
}: { projects?: Project[] } = {}) => {
  const { projects: allProjects } = useProjects();
  const projects = projectsOverride ?? allProjects;

  const { thisWeek, thisMonth, later, all } = useMemo(() => {
    const today = new Date();
    const weekEnd = new Date(today);
    weekEnd.setDate(weekEnd.getDate() + 7);
    const monthEnd = new Date(today.getFullYear(), today.getMonth() + 1, 0);

    const upcoming = projects
      .filter((p) => {
        if (p.archived || p.projectState === "live") return false;
        const d = p.dates.expectedGoLiveDate;
        return d && new Date(d) >= today;
      })
      .sort(
        (a, b) =>
          new Date(a.dates.expectedGoLiveDate!).getTime() -
          new Date(b.dates.expectedGoLiveDate!).getTime(),
      );

    const week: Project[] = [];
    const month: Project[] = [];
    const rest: Project[] = [];

    for (const p of upcoming) {
      const d = new Date(p.dates.expectedGoLiveDate!);
      if (d <= weekEnd) week.push(p);
      else if (d <= monthEnd) month.push(p);
      else rest.push(p);
    }

    return { thisWeek: week, thisMonth: month, later: rest, all: upcoming };
  }, [projects]);

  const weekArr = sumArrCrore(thisWeek.map((p) => p.arr));
  const monthArr = sumArrCrore(thisMonth.map((p) => p.arr));
  const totalArr = sumArrCrore(all.map((p) => p.arr));
  const totalMrr = totalArr / 12;

  const friendlyDateShort = (v: string) =>
    new Date(v).toLocaleDateString("en-GB", { day: "numeric", month: "short" });

  const daysUntil = (v: string) => {
    const today = new Date();
    const diff = Math.round(
      (Date.UTC(
        new Date(v).getUTCFullYear(),
        new Date(v).getUTCMonth(),
        new Date(v).getUTCDate(),
      ) -
        Date.UTC(
          today.getUTCFullYear(),
          today.getUTCMonth(),
          today.getUTCDate(),
        )) /
        86_400_000,
    );
    if (diff === 0) return "today";
    if (diff === 1) return "tomorrow";
    return `in ${diff}d`;
  };

  return (
    <section className="flex max-h-[480px] flex-col rounded-lg bg-card">
      <div className="border-b border-border px-4 py-2.5">
        <p className="text-sm font-semibold text-foreground">Upcoming Go-Lives</p>
        <p className="mt-0.5 text-2xs text-muted-foreground">
          Projects with upcoming expected go-live dates
        </p>
      </div>

      <div className="grid grid-cols-3 gap-2 p-3">
        <StatTile
          icon={AlertTriangle}
          label="This week"
          arr={weekArr}
          count={thisWeek.length}
          tone="bg-warning-soft text-warning-strong"
        />
        <StatTile
          icon={Clock}
          label="This month"
          arr={monthArr}
          count={thisMonth.length}
          tone="bg-pending-soft text-pending-strong"
        />
        <StatTile
          icon={Calendar}
          label="All upcoming"
          arr={totalArr}
          count={all.length}
          tone="bg-muted text-foreground"
        />
      </div>

      <div className="min-h-0 flex-1 overflow-auto">
        <Table wrapperClassName="rounded-none border-0 bg-transparent backdrop-blur-none overflow-visible">
          <TableHeader className="sticky top-0 z-10 bg-card table-header-tint">
            <TableRow className="hover:bg-muted/40 border-b">
              <TableHead className="font-semibold text-foreground">Project</TableHead>
              <TableHead className="font-semibold text-foreground whitespace-nowrap">
                Go-Live Date
              </TableHead>
              <TableHead className="font-semibold text-foreground whitespace-nowrap">
                ARR / MRR
              </TableHead>
              <TableHead className="font-semibold text-foreground whitespace-nowrap">
                State
              </TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {all.length === 0 ? (
              <TableRow>
                <TableCell colSpan={4} className="py-8 text-center text-sm text-muted-foreground">
                  No upcoming go-lives.
                </TableCell>
              </TableRow>
            ) : (
              all.map((project) => {
                const pArr = sumArrCrore([project.arr]);
                const pMrr = pArr / 12;
                const dateStr = project.dates.expectedGoLiveDate!;
                const colors = projectStateColors[project.projectState as ProjectState];
                return (
                  <TableRow
                    key={project.id}
                    className="cursor-pointer hover:bg-muted/50"
                    onClick={() => openProjectInNewTab(project.id)}
                  >
                    <TableCell className="font-medium text-xs">{project.merchantName}</TableCell>
                    <TableCell className="text-xs whitespace-nowrap text-muted-foreground">
                      <span className="font-medium text-foreground">{friendlyDateShort(dateStr)}</span>
                      <span className="ml-1.5 text-2xs">({daysUntil(dateStr)})</span>
                    </TableCell>
                    <TableCell className="text-xs whitespace-nowrap tabular-nums text-muted-foreground">
                      <span className="font-medium text-foreground">{formatCrRupee(pArr)}</span>
                      <span className="ml-1 text-2xs">/ {formatCrRupee(pMrr)} MRR</span>
                    </TableCell>
                    <TableCell>
                      <Badge variant="outline" className={`text-2xs ${colors ?? ""}`}>
                        {projectStateLabels[project.projectState as ProjectState] ?? project.projectState}
                      </Badge>
                    </TableCell>
                  </TableRow>
                );
              })
            )}
          </TableBody>
        </Table>
      </div>

      {all.length > 0 && (
        <div className="flex items-center gap-3 border-t border-border px-4 py-2 text-2xs text-muted-foreground">
          <span className="font-medium text-foreground">{all.length} projects</span>
          <span>·</span>
          <span>
            Total ARR <span className="font-medium text-foreground">{formatCrRupee(totalArr)}</span>
          </span>
          <span>·</span>
          <span>
            MRR <span className="font-medium text-foreground">{formatCrRupee(totalMrr)}</span>
          </span>
        </div>
      )}
    </section>
  );
};
