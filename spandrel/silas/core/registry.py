"""SIL004 AI Service Registry, SIL005 AI Module Discovery Engine, SIL012 AI Service Dependency Manager."""
from __future__ import annotations
import importlib, importlib.util, pkgutil
from dataclasses import dataclass, field, asdict
from ..errors import Conflict, NotFound, ValidationError
from .db import Database, now
from .util import jdumps, jloads


@dataclass
class ServiceDescriptor:
    name: str
    kind: str = "service"            # service | adapter | worker | module
    version: str = "1.0.0"
    capabilities: list[str] = field(default_factory=list)
    depends_on: list[str] = field(default_factory=list)
    optional_packages: list[str] = field(default_factory=list)
    features: list[str] = field(default_factory=list)   # feature codes this service implements
    base_url: str = ""                                    # set when running out-of-process


class ServiceRegistry:
    def __init__(self, db: Database, heartbeat_ttl_s: float = 60):
        self.db, self.ttl = db, heartbeat_ttl_s

    def register(self, d: ServiceDescriptor, status: str = "registered") -> None:
        row = {"kind": d.kind, "version": d.version, "base_url": d.base_url, "capabilities": jdumps(d.capabilities),
               "depends_on": jdumps(d.depends_on), "status": status, "last_heartbeat": now()}
        if self.db.execute("UPDATE service_registry SET kind=?,version=?,base_url=?,capabilities=?,depends_on=?,status=?,last_heartbeat=? WHERE name=?",
                           list(row.values()) + [d.name]) == 0:
            self.db.insert("service_registry", {"name": d.name, "registered_at": now(), **row})

    def heartbeat(self, name: str, status: str = "healthy") -> None:
        if not self.db.execute("UPDATE service_registry SET last_heartbeat=?,status=? WHERE name=?", [now(), status, name]):
            raise NotFound(f"service {name} not registered")

    def set_status(self, name: str, status: str) -> None:
        self.db.execute("UPDATE service_registry SET status=? WHERE name=?", [status, name])

    def deregister(self, name: str) -> bool:
        return bool(self.db.execute("DELETE FROM service_registry WHERE name=?", [name]))

    def get(self, name: str) -> dict:
        r = self.db.one("SELECT * FROM service_registry WHERE name=?", [name])
        if not r:
            raise NotFound(f"service {name} not registered")
        return self._decode(r)

    def _decode(self, r: dict) -> dict:
        r = dict(r)
        r["capabilities"] = jloads(r["capabilities"], [])
        r["depends_on"] = jloads(r["depends_on"], [])
        r["stale"] = bool(r["last_heartbeat"] and now() - r["last_heartbeat"] > self.ttl)
        return r

    def list(self, *, capability: str | None = None, kind: str | None = None) -> list[dict]:
        out = [self._decode(r) for r in self.db.query("SELECT * FROM service_registry ORDER BY name")]
        if capability:
            out = [r for r in out if capability in r["capabilities"]]
        if kind:
            out = [r for r in out if r["kind"] == kind]
        return out

    def find(self, capability: str) -> list[dict]:
        return [r for r in self.list(capability=capability) if r["status"] in ("healthy", "registered", "running") and not r["stale"]]


class DependencyManager:
    """Resolves start order, detects cycles and missing services/optional packages."""

    def __init__(self):
        self.nodes: dict[str, ServiceDescriptor] = {}

    def add(self, d: ServiceDescriptor):
        if d.name in self.nodes:
            raise Conflict(f"duplicate service {d.name}")
        self.nodes[d.name] = d

    def missing_services(self) -> dict[str, list[str]]:
        return {n: [x for x in d.depends_on if x not in self.nodes] for n, d in self.nodes.items() if any(x not in self.nodes for x in d.depends_on)}

    def missing_packages(self) -> dict[str, list[str]]:
        out = {}
        for n, d in self.nodes.items():
            miss = [p for p in d.optional_packages if importlib.util.find_spec(p.split("[")[0].replace("-", "_")) is None]
            if miss:
                out[n] = miss
        return out

    def start_order(self) -> list[str]:
        missing = self.missing_services()
        if missing:
            raise ValidationError("unresolved service dependencies", detail=missing)
        order, state = [], {}
        def visit(n, path):
            if state.get(n) == 2:
                return
            if state.get(n) == 1:
                raise ValidationError("dependency cycle: " + " -> ".join(path + [n]))
            state[n] = 1
            for dep in sorted(self.nodes[n].depends_on):
                visit(dep, path + [n])
            state[n] = 2
            order.append(n)
        for n in sorted(self.nodes):
            visit(n, [])
        return order

    def dependents_of(self, name: str) -> set[str]:
        out, frontier = set(), {name}
        while frontier:
            nxt = {n for n, d in self.nodes.items() if frontier & set(d.depends_on)} - out
            out |= nxt
            frontier = nxt
        return out


class ModuleDiscovery:
    """Scans packages for modules exposing a module-level `SERVICE` (ServiceDescriptor) or `SERVICES` list."""

    def __init__(self, packages: list[str] | None = None):
        self.packages = packages or ["silas.core", "silas.models", "silas.chat", "silas.knowledge"]

    def discover(self) -> list[ServiceDescriptor]:
        found: dict[str, ServiceDescriptor] = {}
        for pkg_name in self.packages:
            pkg = importlib.import_module(pkg_name)
            for mi in pkgutil.iter_modules(pkg.__path__):
                try:
                    mod = importlib.import_module(f"{pkg_name}.{mi.name}")
                except Exception:
                    continue   # optional-dependency modules are reported by DependencyManager, not fatal here
                for d in ([getattr(mod, "SERVICE")] if hasattr(mod, "SERVICE") else []) + list(getattr(mod, "SERVICES", [])):
                    if isinstance(d, ServiceDescriptor):
                        found[d.name] = d
        return list(found.values())
