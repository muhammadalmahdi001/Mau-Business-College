import { useState } from "react";
import { api } from "../../api/client";
import { useAsync } from "../../lib/hooks";
import { AsyncView, Card } from "../../ui/kit";

export default function RoleChanges() {
  const [filter, setFilter] = useState("");
  const [find, setFind] = useState("");
  const list = useAsync<any>(() => api.get("/intg/role-changes", filter ? { blocked: filter } : undefined), [filter]);
  return (
    <Card title="Role changes" sub="Changes to people's roles that came from the portal.">
      <label>Show<select className="input" value={filter} onChange={(e) => setFilter(e.target.value)}>
        <option value="">Everything</option>
        <option value="1">Only stopped changes</option>
        <option value="0">Only completed changes</option>
      </select></label>
      <label>Search<input className="input" value={find} onChange={(e) => setFind(e.target.value)} /></label>
      <AsyncView state={list}>{(d: any) => {
        const rows = d.changes.filter((c: any) => JSON.stringify(c).toLowerCase().includes(find.toLowerCase()));
        return rows.length === 0 ? <p>No role changes to show.</p> : (
          <ul>{rows.map((c: any, i: number) => (
            <li key={i}>
              <b>{c.blocked ? "Stopped" : "Changed"}</b>: {c.user_id}, {c.before_role || "no role"} to {c.after_role || "no role"}. From {c.source}. {c.note} {new Date(c.created_at * 1000).toLocaleString()}
            </li>
          ))}</ul>
        );
      }}</AsyncView>
    </Card>
  );
}
