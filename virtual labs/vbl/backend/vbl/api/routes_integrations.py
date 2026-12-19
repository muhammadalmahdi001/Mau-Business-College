"""Batch 30 - IN002 student information system, IN006 storage, IN007 video links, IN008 digital library over HTTP. Signed-in people only."""

import base64, binascii
from ..errors import ValidationFailed
from .routes import API, Raw, Resp, need, page, route

T_SIS, T_ST, T_VID, T_LIB = "Student information system", "Storage", "Video", "Library"


# ---- IN002 -----------------------------------------------------------------------------------------------------------
@route(
    "POST",
    f"{API}/sis/validate",
    "Check a roster CSV ({csv}) and show what would be added or changed. Nothing is applied yet (administrators)",
    T_SIS,
    body={"csv": (str, True)},
)
def sis_validate(c):
    return Resp(c.v.sis.validate(c.actor, c.body["csv"]), 201)


@route(
    "POST",
    f"{API}/sis/syncs/{{sync_id}}/apply",
    "Apply a validated roster, all or nothing; students are linked by e-mail (administrators)",
    T_SIS,
)
def sis_apply(c):
    return c.v.sis.apply(c.actor, c.params["sync_id"])


@route(
    "GET",
    f"{API}/sis/records",
    "Roster entries (status, linked=true|false)",
    T_SIS,
    query=("status", "linked", "limit", "offset"),
)
def sis_records(c):
    lk = c.query.get("linked")
    if lk not in (None, "true", "false"):
        raise ValidationFailed("linked must be true or false")
    return page(
        c,
        c.v.sis.list_records(
            c.actor, c.query.get("status"), None if lk is None else lk == "true"
        ),
    )


@route(
    "POST",
    f"{API}/sis/records/{{admission_no}}/link",
    "Link a roster entry to a Lab student (administrators)",
    T_SIS,
    body={"user_id": (str, True)},
)
def sis_link(c):
    return c.v.sis.link(c.actor, c.params["admission_no"], c.body["user_id"])


@route("GET", f"{API}/sis/reconcile", "Where the roster and the Lab disagree", T_SIS)
def sis_reconcile(c):
    return c.v.sis.reconcile(c.actor)


@route(
    "GET",
    f"{API}/sis/results.csv",
    "Competency status per linked student, for the student information system",
    T_SIS,
    response="csv",
)
def sis_results(c):
    return Raw(
        c.v.sis.export_results(c.actor).encode(),
        "text/csv; charset=utf-8",
        {"Content-Disposition": "attachment; filename=results.csv"},
    )


# ---- IN006 -----------------------------------------------------------------------------------------------------------
@route(
    "POST",
    f"{API}/storage/files",
    "Upload a file ({name, data_base64, company_id?}). Checked like every upload; the size the API accepts is limited by VBL_MAX_BODY",
    T_ST,
    body={"name": (str, True), "data_base64": (str, True), "company_id": (str, False)},
)
def st_put(c):
    try:
        data = base64.b64decode(c.body["data_base64"], validate=True)
    except (binascii.Error, ValueError):
        raise ValidationFailed("data_base64 is not valid base64")
    return Resp(
        c.v.storage.put(c.actor, c.body["name"], data, c.body.get("company_id")), 201
    )


@route(
    "GET",
    f"{API}/storage/files",
    "Your files (staff see the institution's; company_id lists a company's)",
    T_ST,
    query=("company_id", "limit", "offset"),
)
def st_list(c):
    return page(c, c.v.storage.list(c.actor, c.query.get("company_id")))


@route("GET", f"{API}/storage/files/{{file_id}}", "A file's details", T_ST)
def st_meta(c):
    return c.v.storage.meta(c.actor, c.params["file_id"])


@route(
    "GET",
    f"{API}/storage/files/{{file_id}}/content",
    "Download a file (checksum verified first)",
    T_ST,
    response="file",
)
def st_get(c):
    meta, data = c.v.storage.get(c.actor, c.params["file_id"])
    return Raw(
        data,
        meta["content_type"],
        {
            "Content-Disposition": f'attachment; filename="{meta["name"]}"',
            "Cache-Control": "no-store",
        },
    )


@route(
    "DELETE", f"{API}/storage/files/{{file_id}}", "Delete a file (owner or staff)", T_ST
)
def st_delete(c):
    return c.v.storage.delete(c.actor, c.params["file_id"])


@route("GET", f"{API}/storage/usage", "Space used and the quota (administrators)", T_ST)
def st_usage(c):
    return c.v.storage.usage(c.actor)


@route(
    "PUT",
    f"{API}/storage/quota/{{institution_id}}",
    "Set an institution's quota (platform administrator)",
    T_ST,
    body={"quota_bytes": (int, True)},
)
def st_quota(c):
    return c.v.storage.set_quota(
        c.actor, c.params["institution_id"], c.body["quota_bytes"]
    )


# ---- IN007 -----------------------------------------------------------------------------------------------------------
@route(
    "POST",
    f"{API}/videos",
    "Add a video or live-session link (YouTube, Vimeo, Meet, Zoom, Teams, Jitsi; staff)",
    T_VID,
    body={
        "title": (str, True),
        "url": (str, True),
        "unit_id": (str, False),
        "duration_s": (int, False),
        "starts_at": (str, False),
    },
)
def vid_add(c):
    b = c.body
    return Resp(
        c.v.links.add_video(
            c.actor,
            b["title"],
            b["url"],
            b.get("unit_id"),
            b.get("duration_s"),
            b.get("starts_at"),
        ),
        201,
    )


@route(
    "GET",
    f"{API}/videos",
    "Videos and live sessions (students see published ones)",
    T_VID,
    query=("unit_id", "limit", "offset"),
)
def vid_list(c):
    return page(c, c.v.links.list_videos(c.actor, c.query.get("unit_id")))


@route(
    "POST",
    f"{API}/videos/{{video_id}}/status",
    "Publish or hide a video (staff)",
    T_VID,
    body={"status": (str, True)},
)
def vid_status(c):
    return c.v.links.set_video_status(c.actor, c.params["video_id"], c.body["status"])


@route(
    "POST",
    f"{API}/videos/{{video_id}}/progress",
    "Record how far you have watched (students)",
    T_VID,
    body={"seconds": (int, True)},
)
def vid_progress(c):
    return c.v.links.record_progress(c.actor, c.params["video_id"], c.body["seconds"])


@route("GET", f"{API}/videos/{{video_id}}/report", "Who has watched (staff)", T_VID)
def vid_report(c):
    return c.v.links.video_report(c.actor, c.params["video_id"])


@route(
    "GET",
    f"{API}/me/video-progress",
    "Your watch progress",
    T_VID,
    query=("limit", "offset"),
)
def vid_mine(c):
    return page(c, c.v.links.my_progress(c.actor))


# ---- IN008 -----------------------------------------------------------------------------------------------------------
@route(
    "POST",
    f"{API}/library/items",
    "Add a catalogue item (staff). ISBNs are checked",
    T_LIB,
    body={
        "title": (str, True),
        "authors": (str, False),
        "kind": (str, False),
        "isbn": (str, False),
        "url": (str, False),
        "publisher": (str, False),
        "year": (int, False),
        "tags": (list, False),
    },
)
def lib_add(c):
    return Resp(c.v.links.add_item(c.actor, **c.body), 201)


@route(
    "GET",
    f"{API}/library/items",
    "Search the catalogue (q, kind, tag)",
    T_LIB,
    query=("q", "kind", "tag", "limit", "offset"),
)
def lib_search(c):
    return page(
        c,
        c.v.links.search(
            c.actor, c.query.get("q"), c.query.get("kind"), c.query.get("tag"), 200
        ),
    )


@route("DELETE", f"{API}/library/items/{{item_id}}", "Retire an item (staff)", T_LIB)
def lib_retire(c):
    return c.v.links.retire_item(c.actor, c.params["item_id"])


@route(
    "POST",
    f"{API}/library/import",
    "Import a catalogue CSV ({csv}); all or nothing, duplicate ISBNs are reported (staff)",
    T_LIB,
    body={"csv": (str, True)},
)
def lib_import(c):
    return Resp(c.v.links.import_catalog(c.actor, c.body["csv"]), 201)


@route("GET", f"{API}/units/{{unit_id}}/reading", "A unit's reading list", T_LIB)
def lib_reading(c):
    return c.v.links.reading_list(c.actor, c.params["unit_id"])


@route(
    "PUT",
    f"{API}/units/{{unit_id}}/reading/{{item_id}}",
    "Put an item on a unit's reading list (staff)",
    T_LIB,
    body={"required": (bool, False)},
)
def lib_reading_set(c):
    return c.v.links.set_reading(
        c.actor, c.params["unit_id"], c.params["item_id"], bool(c.body.get("required"))
    )


@route(
    "DELETE",
    f"{API}/units/{{unit_id}}/reading/{{item_id}}",
    "Take an item off a reading list (staff)",
    T_LIB,
)
def lib_reading_remove(c):
    return c.v.links.remove_reading(c.actor, c.params["unit_id"], c.params["item_id"])


@route("GET", f"{API}/me/shelf", "Your saved items", T_LIB, query=("limit", "offset"))
def lib_shelf(c):
    return page(c, c.v.links.shelf(c.actor))


@route(
    "PUT",
    f"{API}/me/shelf/{{item_id}}",
    "Save an item to your shelf",
    T_LIB,
    body={"note": (str, False)},
)
def lib_shelf_add(c):
    return c.v.links.shelf_add(c.actor, c.params["item_id"], c.body.get("note"))


@route("DELETE", f"{API}/me/shelf/{{item_id}}", "Remove an item from your shelf", T_LIB)
def lib_shelf_remove(c):
    return c.v.links.shelf_remove(c.actor, c.params["item_id"])
