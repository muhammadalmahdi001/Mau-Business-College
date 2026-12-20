import { defineService } from "../../core/service";
export default defineService<
  {
    learnerFirstName: string;
    returnedItems: Array<{ title: string; comment: string }>;
    assessorName: string;
  },
  { subject: string; body: string; itemCount: number }
>(
  { code: "POE-NOT-004", name: "Notify learners when evidence is returned", roles: "any" },
  ({ learnerFirstName, returnedItems, assessorName }) => ({
    subject: `${returnedItems.length} evidence item(s) returned for correction`,
    body: `Hello ${learnerFirstName}, ${assessorName} has returned ${returnedItems.length} item(s). Open each item to read the feedback: ${returnedItems
      .map((i) => i.title)
      .slice(0, 5)
      .join("; ")}.`,
    itemCount: returnedItems.length,
  }),
);
