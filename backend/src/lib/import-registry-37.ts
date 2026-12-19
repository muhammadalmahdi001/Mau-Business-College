// A37 DATA — one table: entity name → importer service. data-import-rules / data-import-service / the import route dispatch through it.
import type { NewEntity } from "./a37-data-rules.js";
import type { Importer } from "./import-kit-37.js";
import { trainerImporter } from "./trainer-import-service.js";
import { cohortImporter } from "./cohort-import-service.js";
import { curriculumImporter } from "./curriculum-import-service.js";
import { learningContentImporter } from "./learning-content-import-service.js";
import { assignmentImporter } from "./assignment-import-service.js";
import { gradeImporter } from "./grade-csv-import-service.js";
import { attendanceImporter } from "./attendance-csv-import-service.js";
import { competencyImporter } from "./competency-record-import-service.js";
import { userUpdateImporter } from "./bulk-user-update-service.js";
export const IMPORTERS37: Record<NewEntity, Importer> = {
  trainers: trainerImporter,
  cohorts: cohortImporter,
  curriculum: curriculumImporter,
  content: learningContentImporter,
  assignments: assignmentImporter,
  grades: gradeImporter,
  attendance: attendanceImporter,
  competencies: competencyImporter,
  userupdates: userUpdateImporter,
};
