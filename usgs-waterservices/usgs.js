(function () {
  "use strict";

  var API = "https://api.waterdata.usgs.gov/ogcapi/v1/collections/";
  var GUIDE = "https://api.waterdata.usgs.gov/docs/ogcapi/migration/";
  var STATS_DOCS = "https://api.waterdata.usgs.gov/statistics/v0/docs";
  var CAMPAIGN_DOCS = "https://waterdata.usgs.gov/blog/nwisweb-decommission-campaign3/";
  var LIMIT = "50000";
  var MAX_CONTINUOUS_DAYS = 1100;

  var HOSTS = {
    "waterservices.usgs.gov": "ws",
    "nwis.waterservices.usgs.gov": "ws",
    "waterdata.usgs.gov": "nw",
    "nwis.waterdata.usgs.gov": "nw"
  };

  var SERVICE_NAMES = {
    iv: "WaterServices /nwis/iv",
    dv: "WaterServices /nwis/dv",
    site: "WaterServices /nwis/site",
    stat: "WaterServices /nwis/stat",
    gwlevels: "WaterServices /nwis/gwlevels",
    "nwis-uv": "NWISWeb /nwis/uv",
    "nwis-dv": "NWISWeb /nwis/dv",
    "nwis-inventory": "NWISWeb /nwis/inventory",
    "nwis-measurements": "NWISWeb measurements",
    "nwis-peak": "NWISWeb peaks",
    "nwisweb-graph": "NWISWeb graph"
  };

  function decodeEntities(s) {
    return String(s == null ? "" : s)
      .replace(/&amp;/gi, "&")
      .replace(/&#0*38;/g, "&");
  }

  function isKnownOldLink(text) {
    return /^https?:\/\/(?:[a-z0-9-]+\.)?(?:waterservices|waterdata)\.usgs\.gov(?::\d+)?(?:\/|$)/i.test(text);
  }

  function trimUrl(raw) {
    var u = decodeEntities(raw).trim();
    u = u.replace(/[.,;:!?]+$/g, "");
    while (/[\)\]\}]$/.test(u)) u = u.slice(0, -1);
    u = u.replace(/[.,;:!?]+$/g, "");
    return u;
  }

  // "...?sites=1" + "&parameterCd=2": what was read is only the first part of the link.
  function isCut(url, after, next) {
    return /[&?][A-Za-z_]+=?$/.test(url) ||
      /^["'`]\s*(?:\+|\.\s*["'$(]|,\s*["'`]&)/.test(after) ||
      (/^["'`]?\s*[+.,\\]?\s*$/.test(after) && /^\s*[+.]?\s*[A-Za-z]?["'`]&/.test(next || ""));
  }

  function markCut(r) {
    if (!r.links.length) return r;
    r.status = "partial";
    r.sentence += " Your code adds more after this part, so paste the whole link in one piece.";
    return r;
  }

  function extractLinks(text) {
    text = String(text == null ? "" : text);
    var re = /https?:\/\/[^\s<>"'`]+/gi;
    var seen = Object.create(null), order = [], m, url;
    while ((m = re.exec(text))) {
      url = trimUrl(m[0]);
      if (!isKnownOldLink(url)) continue;
      if (!seen[url]) {
        seen[url] = { url: url, count: 0 };
        order.push(seen[url]);
      }
      seen[url].count++;
      var tail = text.slice(m.index + m[0].length, m.index + m[0].length + 300).split(/\r?\n/);
      if (isCut(url, tail[0], tail[1])) seen[url].cut = true;
    }
    return order;
  }

  function encodeValue(v) {
    return encodeURIComponent(String(v))
      .replace(/%2C/gi, ",")
      .replace(/%2F/gi, "/")
      .replace(/%3A/gi, ":");
  }

  function buildApiUrl(collection, pairs) {
    var parts = [];
    pairs.forEach(function (p) {
      if (p[1] === "" || p[1] === null || p[1] === undefined) return;
      parts.push(encodeURIComponent(p[0]) + "=" + encodeValue(p[1]));
    });
    return API + collection + "/items?" + parts.join("&");
  }

  function makeUrl(text) {
    try {
      return new URL(text);
    } catch (e) {
      return null;
    }
  }

  function collapsePath(pathname) {
    var p = pathname.replace(/\/+$/, "");
    if (!p) p = "/";
    return p.toLowerCase();
  }

  function parseQuery(u) {
    var q = Object.create(null);
    u.searchParams.forEach(function (v, k) {
      var key = k.toLowerCase();
      if (!q[key]) q[key] = [];
      q[key].push(v);
    });
    return q;
  }

  function param(q, names) {
    for (var i = 0; i < names.length; i++) {
      var arr = q[names[i]];
      if (arr && arr.length) return arr[arr.length - 1];
    }
    return "";
  }

  function hasAny(q, names) {
    for (var i = 0; i < names.length; i++) if (q[names[i]] && q[names[i]].length) return names[i];
    return "";
  }

  function siteList(raw, agency) {
    var out = { ids: [], bad: [] };
    if (!raw) return out;
    String(raw).split(/[;,]+/).forEach(function (tok) {
      tok = tok.trim();
      if (!tok) return;
      if (tok.indexOf(":") !== -1) {
        var bits = tok.split(":");
        if (bits.length === 2 && /^[A-Za-z0-9_]+$/.test(bits[0]) && /^[A-Za-z0-9_]+$/.test(bits[1])) {
          out.ids.push(bits[0].toUpperCase() + "-" + bits[1]);
          return;
        }
      }
      if (/^[A-Za-z][A-Za-z0-9]*-\d[A-Za-z0-9]*$/.test(tok)) {
        out.ids.push(tok);
        return;
      }
      if (/^\d[A-Za-z0-9]*$/.test(tok)) {
        var ag = (agency && /^[A-Za-z][A-Za-z0-9]*$/.test(agency)) ? agency.toUpperCase() : "USGS";
        out.ids.push(ag + "-" + tok);
        return;
      }
      out.bad.push(tok);
    });
    return out;
  }

  function normaliseDates(startRaw, endRaw, periodRaw, daily) {
    var res = { start: "", end: "", period: "", notes: [], unsupported: [], naive: false };
    startRaw = String(startRaw || "").trim();
    endRaw = String(endRaw || "").trim();
    periodRaw = String(periodRaw || "").trim();

    function oneDate(v) {
      if (!v) return "";
      if (/^\d{4}-\d{2}-\d{2}$/.test(v)) return v;
      var m = /^(\d{4}-\d{2}-\d{2})[T ](\d{2}:\d{2})(?::(\d{2})(?:\.\d+)?)?(Z|[+-]\d{2}:?\d{2})?$/i.exec(v);
      if (!m) return "";
      var datePart = m[1], hm = m[2], sec = m[3] || "00", zone = m[4] || "";
      var iso = datePart + "T" + hm + ":" + sec + (zone || "Z");
      if (zone && !/^Z$/i.test(zone)) {
        var z = zone.replace(/^([+-]\d{2})(\d{2})$/, "$1:$2");
        iso = datePart + "T" + hm + ":" + sec + z;
      }
      var d = new Date(iso);
      if (isNaN(d.getTime())) return "";
      if (!zone) res.naive = true;
      return toUtcIso(d);
    }

    if (startRaw || endRaw) {
      res.start = oneDate(startRaw);
      res.end = oneDate(endRaw);
      if (startRaw && !res.start) res.unsupported.push("startDT");
      if (endRaw && !res.end) res.unsupported.push("endDT");
      if (!startRaw && endRaw) res.notes.push("the old link needs startDT with endDT, so the new link has an open start");
    } else if (periodRaw) {
      if (durationMs(periodRaw) === null) {
        res.unsupported.push("period=" + periodRaw);
      } else {
        // time=P7D counts back from now on every request, datetime takes dates only (both tried live 1 Jan 2027)
        res.period = periodRaw.toUpperCase().replace(/^P(\d+)W$/, function (_, w) { return "P" + w * 7 + "D"; });
        res.notes.push("period=" + periodRaw + " becomes time=" + res.period + ", so it still counts back from now");
      }
    }

    if (daily && res.start && res.start.indexOf("T") !== -1) res.start = res.start.slice(0, 10);
    if (daily && res.end && res.end.indexOf("T") !== -1) res.end = res.end.slice(0, 10);
    return res;
  }

  // A date without a time meant the whole day at the site. The new continuous endpoint reads it as midnight UTC.
  function wholeDays(d) {
    if (/^\d{4}-\d{2}-\d{2}$/.test(d.start)) { d.start += "T00:00:00Z"; d.naive = true; }
    if (/^\d{4}-\d{2}-\d{2}$/.test(d.end)) { d.end += "T23:59:59Z"; d.naive = true; }
  }

  function toUtcIso(d) {
    return d.toISOString().replace(/\.\d{3}Z$/, "Z");
  }

  function durationMs(text) {
    var m = /^P(?:(\d+)W)?(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:(\d+(?:\.\d+)?)S)?)?$/i.exec(String(text || "").trim());
    if (!m) return null;
    if (!m[1] && !m[2] && !m[3] && !m[4] && !m[5]) return null;
    var w = +(m[1] || 0), d = +(m[2] || 0), h = +(m[3] || 0), mi = +(m[4] || 0), s = +(m[5] || 0);
    return (((w * 7 + d) * 24 + h) * 60 + mi) * 60 * 1000 + s * 1000;
  }

  function formatChoice(raw, defaultF, allowCsvDefault) {
    var clean = String(raw || "").trim().toLowerCase().replace(/\s+/g, "");
    var res = { f: defaultF, partial: "", note: "" };
    if (!clean) return res;
    if (/waterml|xml/.test(clean)) {
      res.f = "json";
      res.partial = "WaterML has no direct replacement found, so the link asks for JSON";
      return res;
    }
    if (/rdb/.test(clean)) {
      res.f = "csv";
      res.note = "there is no RDB, so the link asks for CSV";
      return res;
    }
    if (/json/.test(clean)) { res.f = "json"; return res; }
    if (/csv/.test(clean)) { res.f = "csv"; return res; }
    if (clean === "mapper" || /^g[me]/.test(clean)) {
      res.f = "json";
      res.partial = "KML or mapper XML has no direct replacement found, so the link asks for JSON";
      return res;
    }
    if (allowCsvDefault) {
      res.partial = "format=" + raw + " has no direct replacement found, so the link asks for " + String(defaultF).toUpperCase();
      return res;
    }
    res.partial = "format=" + raw + " has no direct replacement found, so the link asks for " + String(defaultF).toUpperCase();
    return res;
  }

  function displayKey(k) {
    var names = { statecd: "stateCd", countycd: "countyCd", countycds: "countyCds", siteoutput: "siteOutput", sitestatus: "siteStatus", sitetype: "siteType", huc: "huc", bbox: "bBox", altmin: "altMin", altmax: "altMax", drainareamin: "drainAreaMin", drainareamax: "drainAreaMax", modifiedsince: "modifiedSince", parametercd: "parameterCd", startdt: "startDT", enddt: "endDT", statcd: "statCd", agencycd: "agencyCd", seriescatalogoutput: "seriesCatalogOutput", outputdatatypecd: "outputDataTypeCd" };
    return names[String(k).toLowerCase()] || k;
  }

  function unsupportedClause(list) {
    if (!list || !list.length) return "";
    var uniq = [], seen = {};
    list.forEach(function (x) { if (!seen[x]) { seen[x] = 1; uniq.push(x); } });
    var names = uniq.join(", ");
    return names + " " + (uniq.length === 1 ? "has" : "have") + " no direct replacement found, so the link drops " + (uniq.length === 1 ? "it" : "them");
  }

  function joinSentence(lead, clauses) {
    clauses = clauses.filter(function (c) { return c; });
    if (!clauses.length) return lead + ".";
    return lead + " " + clauses.join(", ") + ".";
  }

  function baseDataClauses(parts) {
    var c = [];
    if (parts.site) c.push(parts.site);
    if (parts.multi) c.push(parts.multi);
    if (parts.dates) c.push(parts.dates);
    if (parts.serviceClause) c.push(parts.serviceClause);
    c.push("returns value as text");
    c.push("pages with limit and next");
    if (parts.formatNote) c.push(parts.formatNote);
    if (parts.formatPartial) c.push(parts.formatPartial);
    if (parts.unsupported) c.push(parts.unsupported);
    if (parts.extra) parts.extra.forEach(function (x) { if (x) c.push(x); });
    return c;
  }

  function noReplacement(old, service, reason, guide, extraLinks, status) {
    return {
      old: old,
      service: service || "",
      status: status || "none",
      links: [],
      extraLinks: extraLinks || [],
      sentence: reason,
      guideUrl: guide || GUIDE,
      tryable: false,
      tryUrl: ""
    };
  }

  function makeConverted(old, service, links, sentence, status, guide) {
    var tryUrl = "";
    for (var i = 0; i < links.length; i++) {
      if (/^https:\/\/api\.waterdata\.usgs\.gov\//.test(links[i].url)) {
        if (!tryUrl) tryUrl = links[i].url;
        links[i].tryable = true;
      }
    }
    return {
      old: old,
      service: service,
      status: status || "mapped",
      links: links,
      extraLinks: [],
      sentence: sentence,
      guideUrl: guide || GUIDE,
      tryable: !!tryUrl,
      tryUrl: tryUrl
    };
  }

  function commonFormat(fmtInfo, clauses) {
    if (fmtInfo.note) clauses.push(fmtInfo.note);
    if (fmtInfo.partial) clauses.push(fmtInfo.partial);
  }

  function datePair(d) {
    if (d.period) return ["time", d.period];
    return ["datetime", (d.start || "..") + "/" + (d.end || "..")];
  }

  function dateClauses(d, continuous) {
    var list = [];
    if (d.start || d.end) {
      var isDaily = /^\d{4}-\d{2}-\d{2}$/.test(d.start || d.end);
      if (isDaily) list.push("dates stay calendar dates and timestamps are in UTC");
      else list.push("dates and times are in UTC");
      if (d.naive) list.push("the old link meant local time at the site and the new one reads UTC, so shift the hours");
      if (continuous && d.start && d.end && /^\d{4}-\d{2}-\d{2}T/.test(d.start)) {
        var days = (new Date(d.end).getTime() - new Date(d.start).getTime()) / 86400000;
        if (days > MAX_CONTINUOUS_DAYS) list.push("continuous allows only 3 years per request, so split this range");
      }
    }
    if (d.period) {
      list.push("times are in UTC");
      if (continuous && durationMs(d.period) / 86400000 > MAX_CONTINUOUS_DAYS) list.push("continuous allows only 3 years per request, so split this range");
    }
    d.notes.forEach(function (n) { if (list.indexOf(n) === -1) list.push(n); });
    return list;
  }

  function extraParamClauses(unsupported, keepAgency, agencyVal) {
    var list = [];
    if (keepAgency && agencyVal) list.push("");
    var uc = unsupportedClause(unsupported);
    if (uc) list.push(uc);
    return list;
  }

  function convertIvDv(old, q, u, isDv) {
    var service = isDv ? "dv" : "iv";
    var agency = param(q, ["agencycd", "agency_code"]);
    var rawSites = param(q, ["sites", "site", "location"]);
    var sites = siteList(rawSites, agency);
    var rawParams = param(q, ["parametercd", "parametercds", "variable", "variables", "var", "vars", "parmcd", "parameter_code"]);
    var rawStat = isDv ? param(q, ["statcd", "statisticcd", "statistic_id"]) : "";
    var startRaw = param(q, ["startdt", "start_dt"]);
    var endRaw = param(q, ["enddt", "end_dt"]);
    var periodRaw = param(q, ["period"]);
    var fmtRaw = param(q, ["format"]);
    var modified = param(q, ["modifiedsince", "modified_since"]);

    var recognised = ["sites", "site", "location", "parametercd", "parametercds", "variable", "variables", "var", "vars", "parmcd", "parameter_code",
      "startdt", "start_dt", "enddt", "end_dt", "period", "format", "agencycd", "agency_code", "modifiedsince", "modified_since", "indent"];
    if (isDv) recognised = recognised.concat(["statcd", "statisticcd", "statistic_id"]);

    var unsupported = [];
    Object.keys(q).forEach(function (k) {
      if (recognised.indexOf(k) !== -1) return;
      if (k === "sitestatus" || k === "site_status") {
        var v = param(q, ["sitestatus", "site_status"]);
        if (v && v.toLowerCase() !== "all") unsupported.push("siteStatus=" + v);
        return;
      }
      unsupported.push(displayKey(k));
    });

    if (sites.bad.length) {
      return noReplacement(old, SERVICE_NAMES[service], "This link has a site value that could not be read: " + sites.bad.join(", ") + ".");
    }
    if (!sites.ids.length) {
      if (Object.keys(q).some(function (k) { return /^(statecd|huc|hucs|bbox|countycd|countycds)$/.test(k); })) {
        return noReplacement(old, SERVICE_NAMES[service], "We found no direct replacement for the area filter in this old link; the guide says to query monitoring-locations first and pass the monitoring location IDs." +
          (isDv && q.bbox ? " For a bBox, the guide says the new daily endpoint also takes bbox." : ""));
      }
      return noReplacement(old, SERVICE_NAMES[service], "We found no direct replacement for this old link because it has no site number that can be converted.");
    }

    var fmt = formatChoice(fmtRaw, "json");
    var fmtNote = fmt.f;
    var dates = normaliseDates(startRaw, endRaw, periodRaw, isDv);
    if (!isDv) wholeDays(dates);
    unsupported = unsupported.concat(dates.unsupported);
    var hasDates = !!(dates.start || dates.end || dates.period);

    var collection;
    if (isDv) collection = hasDates ? "daily" : "latest-daily";
    else collection = hasDates ? "continuous" : "latest-continuous";

    var pairs = [["f", fmt.f]];
    pairs.push(["monitoring_location_id", sites.ids.join(",")]);
    if (rawParams) {
      var plist = String(rawParams).split(",").map(function (s) { return s.trim(); }).filter(Boolean);
      if (plist.length) pairs.push(["parameter_code", plist.join(",")]);
    }
    if (isDv && rawStat) {
      var slist = String(rawStat).split(",").map(function (s) { return s.trim(); }).filter(Boolean);
      if (slist.length && slist[0].toLowerCase() !== "all") pairs.push(["statistic_id", slist.join(",")]);
    }
    if (hasDates) pairs.push(datePair(dates));
    if (modified) pairs.push(["last_modified", modified]);
    if (agency) pairs.push(["agency_code", agency.toUpperCase()]);
    pairs.push(["limit", LIMIT]);

    var url = buildApiUrl(collection, pairs);
    var clauses = [];
    var siteClause = "adds " + (agency || "USGS").toUpperCase() + "- in front of the site number";
    var dcl = dateClauses(dates, !isDv);
    var dateText = dcl.join("; ");
    if (!dateText) dateText = "reads times in UTC";
    var formatNote = fmt.note;
    if (!fmt.note && fmtRaw && /json/.test(fmtRaw.toLowerCase())) formatNote = "JSON stays JSON, with one feature per row";
    var formatPartial = fmt.partial;
    var unsupportedText = unsupportedClause(unsupported);
    clauses = baseDataClauses({
      site: siteClause,
      multi: "takes one parameter or several comma-separated parameters in one request",
      dates: dateText,
      formatNote: formatNote,
      formatPartial: formatPartial,
      unsupported: unsupportedText
    });
    if (isDv && !hasDates && rawStat) clauses.push("the statistic code stays statistic_id");
    if (isDv && hasDates && rawStat && rawStat.toLowerCase() !== "all") clauses.push("the statistic code stays statistic_id");
    if (!isDv && hasDates) clauses.push("the new link keeps within three years per request");
    var status = (fmt.partial || unsupported.length || dates.naive || dates.notes.some(function (n) { return /open start/.test(n); })) ? "partial" : "mapped";
    var sentence = joinSentence("The new " + collection + " link", clauses);
    return makeConverted(old, SERVICE_NAMES[service], [{ label: "New link", url: url }], sentence, status);
  }

  function convertSite(old, q, u) {
    var rawSites = param(q, ["sites", "site", "location"]);
    var agency = param(q, ["agencycd", "agency_code"]);
    var sites = siteList(rawSites, agency);
    var fmtRaw = param(q, ["format"]);
    var seriesRaw = param(q, ["seriescatalogoutput", "seriescatalog"]);
    var outputRaw = param(q, ["outputdatatypecd"]);
    var service = "site";
    var isSeries = (seriesRaw && /^true$/i.test(seriesRaw.trim())) || !!outputRaw;

    var recognised = ["sites", "site", "location", "format", "seriescatalogoutput", "seriescatalog", "outputdatatypecd",
      "siteoutput", "site_output", "agencycd", "agency_code", "indent"];
    var unsupported = [];
    Object.keys(q).forEach(function (k) {
      if (recognised.indexOf(k) !== -1) return;
      if (k === "sitestatus" || k === "site_status") {
        var v = param(q, ["sitestatus", "site_status"]);
        if (v && v.toLowerCase() !== "all") unsupported.push("siteStatus=" + v);
        return;
      }
      unsupported.push(displayKey(k));
    });

    if (sites.bad.length) {
      return noReplacement(old, SERVICE_NAMES[service], "This link has a site value that could not be read: " + sites.bad.join(", ") + ".");
    }
    if (!sites.ids.length) {
      if (isSeries && (Object.keys(q).length <= 2)) {
        return noReplacement(old, SERVICE_NAMES[service], "We found no direct replacement for this old site catalog link because it has no site number; query monitoring-locations first.");
      }
      return noReplacement(old, SERVICE_NAMES[service], "We found no direct replacement for this old site link without a site number; the guide says to query monitoring-locations first and use the IDs in the next request.");
    }

    var fmt = formatChoice(fmtRaw, isSeries ? "json" : "csv", true);
    if (!fmtRaw && !isSeries) fmt.note = "there is no RDB, so the link asks for CSV";
    var collection = isSeries ? "time-series-metadata" : "monitoring-locations";
    var pairs = [["f", fmt.f]];
    if (isSeries) pairs.push(["monitoring_location_id", sites.ids.join(",")]);
    else pairs.push(["id", sites.ids.join(",")]);
    if (agency && !isSeries) pairs.push(["agency_code", agency.toUpperCase()]);
    pairs.push(["limit", LIMIT]);
    var url = buildApiUrl(collection, pairs);
    var clauses = ["adds " + (agency || "USGS").toUpperCase() + "- in front of the site number"];
    if (!isSeries) {
      clauses.push("returns the same site fields under new names");
      clauses.push("pages with limit and next");
    } else {
      clauses.push("returns period of record information per time series");
      clauses.push("water quality period of record and site visits have no direct replacement found on this endpoint");
      clauses.push("pages with limit and next");
    }
    if (fmt.note) clauses.push(fmt.note);
    if (fmt.partial) clauses.push(fmt.partial);
    var uc = unsupportedClause(unsupported);
    if (uc) clauses.push(uc);
    var status = (isSeries || fmt.partial || unsupported.length) ? "partial" : "mapped";
    var sentence = joinSentence("The new " + collection + " link", clauses);
    return makeConverted(old, SERVICE_NAMES[service], [{ label: "New link", url: url }], sentence, status);
  }

  function convertStat(old, q) {
    return noReplacement(old, SERVICE_NAMES.stat,
      "We found no direct replacement for the old statistics service in the migration guide; USGS points to its statistics API documentation instead.",
      GUIDE, [{ label: "Statistics API documentation", url: STATS_DOCS }], "none");
  }

  function convertGwlevels(old, q, u) {
    var rawSites = param(q, ["sites", "site", "location"]);
    var agency = param(q, ["agencycd", "agency_code"]);
    var sites = siteList(rawSites, agency);
    var rawParams = param(q, ["parametercd", "parametercds", "variable", "variables", "var", "vars", "parmcd", "parameter_code"]);
    var startRaw = param(q, ["startdt", "start_dt"]);
    var endRaw = param(q, ["enddt", "end_dt"]);
    var periodRaw = param(q, ["period"]);
    var fmtRaw = param(q, ["format"]);
    var modified = param(q, ["modifiedsince", "modified_since"]);
    var recognised = ["sites", "site", "location", "parametercd", "parametercds", "variable", "variables", "var", "vars", "parmcd", "parameter_code",
      "startdt", "start_dt", "enddt", "end_dt", "period", "format", "agencycd", "agency_code", "modifiedsince", "modified_since", "indent"];
    var unsupported = [];
    Object.keys(q).forEach(function (k) {
      if (recognised.indexOf(k) !== -1) return;
      if (k === "sitestatus" || k === "site_status") {
        var v = param(q, ["sitestatus", "site_status"]);
        if (v && v.toLowerCase() !== "all") unsupported.push("siteStatus=" + v);
        return;
      }
      unsupported.push(displayKey(k));
    });
    if (sites.bad.length) {
      return noReplacement(old, SERVICE_NAMES.gwlevels, "This link has a site value that could not be read: " + sites.bad.join(", ") + ".");
    }
    if (!sites.ids.length) {
      return noReplacement(old, SERVICE_NAMES.gwlevels, "We found no direct replacement for this old link because it has no site number that can be converted.");
    }
    var fmt = formatChoice(fmtRaw, "json");
    var dates = normaliseDates(startRaw, endRaw, periodRaw, false);
    unsupported = unsupported.concat(dates.unsupported);
    var pairs = [["f", fmt.f], ["monitoring_location_id", sites.ids.join(",")]];
    if (rawParams) {
      var plist = String(rawParams).split(",").map(function (s) { return s.trim(); }).filter(Boolean);
      if (plist.length) pairs.push(["parameter_code", plist.join(",")]);
    }
    var hasDates = !!(dates.start || dates.end || dates.period);
    if (hasDates) pairs.push(datePair(dates));
    if (modified) pairs.push(["last_modified", modified]);
    if (agency) pairs.push(["agency_code", agency.toUpperCase()]);
    pairs.push(["limit", LIMIT]);
    var url = buildApiUrl("field-measurements", pairs);
    var dcl = dateClauses(dates, true);
    var clauses = baseDataClauses({
      site: "adds " + (agency || "USGS").toUpperCase() + "- in front of the site number",
      multi: "takes one parameter or several comma-separated parameters in one request",
      dates: dcl.length ? dcl.join("; ") : "reads times in UTC",
      serviceClause: "returns one row per field measurement instead of the latest level per site",
      formatNote: fmt.note,
      formatPartial: fmt.partial,
      unsupported: unsupportedClause(unsupported)
    });
    if (!rawParams) clauses.push("returns streamflow and gage height measurements too, so add the parameter_code of the groundwater level you need");
    if (!hasDates) clauses.push("add dates to keep the request small");
    var status = (fmt.partial || unsupported.length || dates.naive || !rawParams) ? "partial" : "mapped";
    return makeConverted(old, SERVICE_NAMES.gwlevels, [{ label: "New link", url: url }],
      joinSentence("The new field-measurements link", clauses), status);
  }

  function convertMeasurements(old, q, u) {
    var rawSites = param(q, ["site_no", "site", "sites", "search_site_no", "multiple_site_no", "site_id"]);
    var agency = param(q, ["agency_cd", "agencycd", "agency_code"]);
    var sites = siteList(rawSites, agency);
    var fmtRaw = param(q, ["format"]);
    var recognised = ["site_no", "site", "sites", "search_site_no", "multiple_site_no", "site_id", "agency_cd", "agencycd", "agency_code", "format", "indent", "start_dt", "startdt", "start_dt", "begin_date", "end_dt", "enddt", "end_date"];
    var unsupported = [];
    Object.keys(q).forEach(function (k) {
      if (recognised.indexOf(k) === -1) unsupported.push(displayKey(k));
    });
    if (sites.bad.length) {
      return noReplacement(old, SERVICE_NAMES["nwis-measurements"], "This link has a site value that could not be read: " + sites.bad.join(", ") + ".");
    }
    if (!sites.ids.length) {
      return noReplacement(old, SERVICE_NAMES["nwis-measurements"],
        "We found no direct replacement for this old measurements link without a site number; the guide says to query monitoring-locations first and use the IDs.");
    }
    var fmt = formatChoice(fmtRaw, "json");
    var pairs = [["f", fmt.f], ["monitoring_location_id", sites.ids.join(",")]];
    var startRaw = param(q, ["start_dt", "startdt", "begin_date"]);
    var endRaw = param(q, ["end_dt", "enddt", "end_date"]);
    var dates = normaliseDates(startRaw, endRaw, "", false);
    if (dates.start || dates.end) pairs.push(datePair(dates));
    pairs.push(["limit", LIMIT]);
    var url = buildApiUrl("field-measurements", pairs);
    var clauses = baseDataClauses({
      site: "puts " + (agency ? agency.toUpperCase() : "USGS") + "- in front of the site number",
      multi: "takes one parameter or several comma-separated parameters in one request",
      dates: dates.start || dates.end ? dateClauses(dates, true).join("; ") : "reads times in UTC",
      serviceClause: "returns one row per measurement and shows channel data in channel-measurements",
      formatNote: fmt.note || "there is no RDB or expanded RDB, so CSV replaces it",
      formatPartial: fmt.partial,
      unsupported: unsupportedClause(unsupported)
    });
    var status = (fmt.partial || unsupported.length) ? "partial" : "mapped";
    return makeConverted(old, SERVICE_NAMES["nwis-measurements"], [{ label: "New link", url: url }],
      joinSentence("The new field-measurements link", clauses), status);
  }

  function convertPeaks(old, q, u) {
    var rawSites = param(q, ["site_no", "site", "sites", "search_site_no", "multiple_site_no"]);
    var agency = param(q, ["agency_cd", "agencycd", "agency_code"]);
    var sites = siteList(rawSites, agency);
    var fmtRaw = param(q, ["format"]);
    var recognised = ["site_no", "site", "sites", "search_site_no", "multiple_site_no", "agency_cd", "agencycd", "agency_code", "format", "indent"];
    var unsupported = [];
    Object.keys(q).forEach(function (k) {
      if (recognised.indexOf(k) === -1) unsupported.push(displayKey(k));
    });
    if (sites.bad.length) {
      return noReplacement(old, SERVICE_NAMES["nwis-peak"], "This link has a site value that could not be read: " + sites.bad.join(", ") + ".");
    }
    if (!sites.ids.length) {
      return noReplacement(old, SERVICE_NAMES["nwis-peak"],
        "We found no direct replacement for this old peaks link without a site number; the guide says to query monitoring-locations first and use the IDs.");
    }
    var fmt = formatChoice(fmtRaw, "json");
    var pairs = [["f", fmt.f], ["monitoring_location_id", sites.ids.join(",")]];
    pairs.push(["limit", LIMIT]);
    var url = buildApiUrl("peaks", pairs);
    var clauses = baseDataClauses({
      site: "puts " + (agency ? agency.toUpperCase() : "USGS") + "- in front of the site number",
      multi: "takes one parameter or several comma-separated parameters in one request",
      dates: "dates are in UTC",
      serviceClause: "returns one row per peak parameter, so discharge and gage height are separate rows, and qualifier codes become words",
      formatNote: fmt.note,
      formatPartial: fmt.partial,
      unsupported: unsupportedClause(unsupported)
    });
    var status = (fmt.partial || unsupported.length) ? "partial" : "mapped";
    return makeConverted(old, SERVICE_NAMES["nwis-peak"], [{ label: "New link", url: url }],
      joinSentence("The new peaks link", clauses), status);
  }

  function cbParameters(q) {
    var out = [];
    Object.keys(q).forEach(function (k) {
      var m = /^cb_(\d{5})$/.exec(k);
      if (m) {
        var vals = q[k];
        if (vals.some(function (v) { return /^on$/i.test(String(v).trim()); })) out.push(m[1]);
      }
    });
    return out;
  }

  function convertNwisPage(old, q, u, path) {
    var service = "nwis-" + path;
    if (path === "inventory") {
      return noReplacement(old, SERVICE_NAMES["nwis-inventory"],
        "We found no direct replacement for the old inventory page; USGS lists it as retired with no redirect in the campaign 3 blog.",
        GUIDE, [{ label: "USGS NWISWeb Campaign 3 blog", url: CAMPAIGN_DOCS }]);
    }
    if (path === "graph") {
      return noReplacement(old, SERVICE_NAMES["nwisweb-graph"],
        "We found no direct replacement for the old graph image link; USGS points to graphs on the monitoring location page.",
        GUIDE);
    }
    if (path === "measurements") return convertMeasurements(old, q, u);
    if (path === "peak") return convertPeaks(old, q, u);

    var rawSites = param(q, ["site_no", "site", "sites", "search_site_no", "multiple_site_no", "site_id"]);
    var agency = param(q, ["agency_cd", "agencycd", "agency_code"]);
    var sites = siteList(rawSites, agency);
    var fmtRaw = param(q, ["format"]);
    var params = cbParameters(q);
    var extraParams = param(q, ["parametercd", "parameter_cds", "parm_cd", "parameter_code"]);
    if (extraParams) {
      String(extraParams).split(",").forEach(function (p) { p = p.trim(); if (p && params.indexOf(p) === -1) params.push(p); });
    }
    var startRaw = param(q, ["begin_date", "startdt", "start_dt", "start_date"]);
    var endRaw = param(q, ["end_date", "enddt", "end_dt", "end_date"]);
    var periodRaw = param(q, ["period"]).replace(/^(\d+)$/, "P$1D"); // these pages counted in days: period=7
    var recognised = ["site_no", "site", "sites", "search_site_no", "multiple_site_no", "site_id", "agency_cd", "agencycd", "agency_code",
      "format", "indent", "begin_date", "startdt", "start_dt", "start_date", "end_date", "enddt", "end_dt", "period",
      "parametercd", "parameter_cds", "parm_cd", "parameter_code"];
    var unsupported = [];
    Object.keys(q).forEach(function (k) {
      if (recognised.indexOf(k) !== -1) return;
      if (/^cb_\d{5}$/.test(k)) return;
      unsupported.push(displayKey(k));
    });
    if (sites.bad.length) {
      return noReplacement(old, SERVICE_NAMES["nwis-" + path], "This link has a site value that could not be read: " + sites.bad.join(", ") + ".");
    }
    if (!sites.ids.length) {
      return noReplacement(old, SERVICE_NAMES["nwis-" + path], "We found no direct replacement for this old page link without a site number.");
    }
    if (sites.ids.length > 1 && path === "uv") {
      return noReplacement(old, SERVICE_NAMES["nwis-uv"],
        "We found no direct replacement for a multi-site old /uv page; USGS points to My Favorites for multi-site graphs.");
    }
    if (path !== "uv" && path !== "dv") {
      return noReplacement(old, SERVICE_NAMES["nwis-" + path], "We found no direct replacement for this old page link.");
    }

    var fmt = formatChoice(fmtRaw, "json");
    var dates = normaliseDates(startRaw, endRaw, periodRaw, path === "dv");
    if (path === "uv") wholeDays(dates);
    unsupported = unsupported.concat(dates.unsupported);
    var hasDates = !!(dates.start || dates.end || dates.period);
    var links = [];
    if (path === "uv") {
      links.push({ label: "New page", url: "https://waterdata.usgs.gov/monitoring-location/" + sites.ids[0] });
    }
    var collection;
    if (path === "dv") collection = hasDates ? "daily" : "latest-daily";
    else collection = hasDates ? "continuous" : "latest-continuous";
    var pairs = [["f", fmt.f], ["monitoring_location_id", sites.ids.join(",")]];
    if (params.length) pairs.push(["parameter_code", params.join(",")]);
    if (hasDates) pairs.push(datePair(dates));
    pairs.push(["limit", LIMIT]);
    var apiUrl = buildApiUrl(collection, pairs);
    links.push({ label: "New API link", url: apiUrl });

    var clauses = baseDataClauses({
      site: "adds USGS- in front of the site number",
      multi: "takes one parameter or several comma-separated parameters in one request",
      dates: hasDates ? dateClauses(dates, path === "uv").join("; ") : "reads times in UTC",
      formatNote: fmt.note,
      formatPartial: fmt.partial,
      unsupported: unsupportedClause(unsupported)
    });
    var lead = path === "uv"
      ? "The old page redirects to the monitoring location page, and the new " + collection + " link"
      : "The old NWISWeb page is retired, and the new " + collection + " link";
    return makeConverted(old, SERVICE_NAMES["nwis-" + path], links,
      joinSentence(lead, clauses), "partial");
  }

  function convertLink(raw) {
    var old = String(raw == null ? "" : raw).trim();
    if (!old) return { old: old, service: "", status: "error", links: [], extraLinks: [], sentence: "No link was pasted.", guideUrl: GUIDE, tryable: false, tryUrl: "" };
    var cleaned = decodeEntities(old);
    if (/^https?:\/\/[^\/]+\/nwis\/(?:iv|dv|site|stat|stats|gwlevels|peak|measurements)\/(?:format|sites|site|parameterCd|startDT|endDT|period)=/i.test(cleaned)) {
      cleaned = cleaned.replace(/^(https?:\/\/[^\/]+\/nwis\/[^\/]+\/)/i, "$1?");
    }
    if (!/^https?:\/\//i.test(cleaned)) {
      return { old: old, service: "", status: "error", links: [], extraLinks: [], sentence: "This does not look like a link. Paste a link that starts with http or https.", guideUrl: GUIDE, tryable: false, tryUrl: "" };
    }
    var u = makeUrl(cleaned);
    if (!u) {
      return { old: old, service: "", status: "error", links: [], extraLinks: [], sentence: "This link could not be read. Check it for a typing mistake.", guideUrl: GUIDE, tryable: false, tryUrl: "" };
    }
    var hostKey = HOSTS[u.hostname.toLowerCase()] || "";
    if (!hostKey) {
      return { old: old, service: "", status: "error", links: [], extraLinks: [], sentence: "This is not an old USGS water link. Old links start with waterservices.usgs.gov or waterdata.usgs.gov.", guideUrl: GUIDE, tryable: false, tryUrl: "" };
    }
    var path = collapsePath(u.pathname);
    var q = parseQuery(u);
    var res = null;
    if (hostKey === "ws") {
      if (path === "/nwis/iv") res = convertIvDv(cleaned, q, u, false);
      else if (path === "/nwis/dv") res = convertIvDv(cleaned, q, u, true);
      else if (path === "/nwis/site") res = convertSite(cleaned, q, u);
      else if (path === "/nwis/stat" || path === "/nwis/stats") res = convertStat(cleaned, q);
      else if (path === "/nwis/gwlevels") res = convertGwlevels(cleaned, q, u);
      else if (path === "/nwis/peak" || path === "/nwis/peaks") res = convertPeaks(cleaned, q, u);
      else if (path === "/nwis/measurements") res = convertMeasurements(cleaned, q, u);
      else if (path === "/" || path === "/nwis") res = noReplacement(cleaned, "WaterServices home", "We found no direct replacement for the old WaterServices home page; use the new OGC API collections instead.");
    } else {
      if (path === "/nwis/uv") res = convertNwisPage(cleaned, q, u, "uv");
      else if (path === "/nwis/dv") res = convertNwisPage(cleaned, q, u, "dv");
      else if (path === "/nwis/inventory") res = convertNwisPage(cleaned, q, u, "inventory");
      else if (path === "/nwis/measurements" || path === "/measurements") res = convertNwisPage(cleaned, q, u, "measurements");
      else if (path === "/nwis/peak" || path === "/nwis/peaks" || path === "/usa/nwis/peak" || path === "/usa/nwis/peaks") res = convertNwisPage(cleaned, q, u, "peak");
      else if (path === "/nwisweb/graph") res = convertNwisPage(cleaned, q, u, "graph");
      else if (path === "/" || path === "/nwis") res = noReplacement(cleaned, "NWISWeb home", "We found no direct replacement for the old NWISWeb home page; USGS says to use the monitoring location page or the new API.", GUIDE, [{ label: "USGS NWISWeb Campaign 3 blog", url: CAMPAIGN_DOCS }]);
    }
    if (!res) {
      res = noReplacement(cleaned, "", "We found no direct replacement for this old USGS link in the guide.");
    }
    res.old = cleaned;
    return res;
  }

  function convertText(text) {
    var links = extractLinks(text);
    return links.map(function (item) {
      var r = convertLink(item.url);
      r.count = item.count;
      return item.cut ? markCut(r) : r;
    });
  }

  function csvRows(text) {
    var lines = String(text || "").replace(/^\uFEFF/, "").split(/\r?\n/).filter(function (l) { return l.trim() !== ""; });
    if (!lines.length) return [];
    function parseLine(line) {
      var out = [], cur = "", inQ = false;
      for (var i = 0; i < line.length; i++) {
        var ch = line[i];
        if (inQ) {
          if (ch === '"' && line[i + 1] === '"') { cur += '"'; i++; }
          else if (ch === '"') inQ = false;
          else cur += ch;
        } else if (ch === '"') inQ = true;
        else if (ch === ",") { out.push(cur); cur = ""; }
        else cur += ch;
      }
      out.push(cur);
      return out;
    }
    var head = parseLine(lines[0]);
    return lines.slice(1).map(function (line) {
      var vals = parseLine(line), obj = {};
      head.forEach(function (h, i) { obj[h.trim()] = vals[i] !== undefined ? vals[i] : ""; });
      return obj;
    });
  }

  function pickLatest(rows, getTime, getValue) {
    var best = null, bestT = -Infinity;
    rows.forEach(function (r) {
      var t = Date.parse(getTime(r));
      var score = isNaN(t) ? -Infinity : t;
      if (!best || score > bestT) { best = r; bestT = score; }
    });
    return best;
  }

  function summarizeResponse(text, contentType, url) {
    var isJson = /json/i.test(contentType || "") || /^\s*[\{\[]/.test(text || "");
    if (isJson) {
      var data;
      try { data = JSON.parse(text); } catch (e) { return "USGS answered, but the answer was not valid JSON."; }
      if (data && Array.isArray(data.features)) {
        if (!data.features.length) return "USGS returned no rows.";
        var best = pickLatest(data.features, function (f) { return f.properties ? f.properties.time : ""; }, null);
        var p = (best && best.properties) || {};
        var val = p.value === null || p.value === undefined ? "no value" : p.value;
        var unit = p.unit_of_measure ? " " + p.unit_of_measure : "";
        var when = p.time ? " at " + p.time : "";
        return "Latest of " + data.features.length + " row" + (data.features.length === 1 ? "" : "s") + ": " + val + unit + when + ".";
      }
      return "USGS answered with JSON, but no value field was found.";
    }
    var rows = csvRows(text);
    if (!rows.length) return "USGS returned no rows.";
    var keyTime = rows[0].time !== undefined ? "time" : (rows[0].datetime !== undefined ? "datetime" : "");
    var bestRow = keyTime ? pickLatest(rows, function (r) { return r[keyTime]; }, null) : rows[rows.length - 1];
    if (!bestRow) return "USGS returned no rows.";
    var v = bestRow.value !== undefined ? bestRow.value : "no value";
    var un = bestRow.unit_of_measure ? " " + bestRow.unit_of_measure : "";
    var wt = keyTime && bestRow[keyTime] ? " at " + bestRow[keyTime] : "";
    return "Latest of " + rows.length + " row" + (rows.length === 1 ? "" : "s") + ": " + v + un + wt + ".";
  }

  function nowMs() {
    if (typeof performance !== "undefined" && performance.now) return performance.now();
    return Date.now();
  }

  function tryLink(url, out, btn) {
    if (btn) { btn.disabled = true; btn.textContent = "Trying..."; }
    if (out) out.textContent = "Asking USGS...";
    var t0 = nowMs();
    function finish(msg) {
      if (out) out.textContent = msg;
      if (btn) { btn.disabled = false; btn.textContent = "Try it"; }
    }
    if (typeof fetch !== "function") {
      finish("This browser cannot call USGS directly. Open the new link in a tab.");
      return Promise.resolve();
    }
    var p;
    try {
      p = fetch(url, { headers: { "Accept": "application/json, text/csv;q=0.9, */*;q=0.1" } });
    } catch (e) {
      finish("Could not reach USGS (" + (e && e.message ? e.message : "network error") + ") after 0 ms.");
      return Promise.resolve();
    }
    return p.then(function (res) {
      return res.text().then(function (text) {
        var ms = Math.round(nowMs() - t0);
        if (!res.ok) {
          finish("USGS answered HTTP " + res.status + " in " + ms + " ms.");
          return;
        }
        var ct = (res.headers && res.headers.get) ? res.headers.get("content-type") : "";
        finish(summarizeResponse(text, ct, url) + " USGS answered in " + ms + " ms.");
      });
    }, function (err) {
      var ms = Math.round(nowMs() - t0);
      finish("Could not reach USGS (" + (err && err.message ? err.message : "network error") + ") after " + ms + " ms.");
    });
  }

  function el(doc, tag, cls, text) {
    var n = doc.createElement(tag);
    if (cls) n.className = cls;
    if (text !== undefined && text !== null) n.textContent = String(text);
    return n;
  }

  function renderResults(container, results, doc) {
    doc = doc || document;
    while (container.firstChild) container.removeChild(container.firstChild);
    results.forEach(function (r) {
      var card = el(doc, "article", "hit");
      card.setAttribute("data-status", r.status);
      var head = el(doc, "div", "hit__head");
      head.appendChild(el(doc, "h3", "hit__name", r.service || "Old link"));
      var tagText = r.status === "mapped" ? "New link ready" : r.status === "partial" ? "Partly converted" : r.status === "none" ? "No direct replacement found" : "Link not read";
      var tag = el(doc, "span", "hit__tag" + (r.status === "none" || r.status === "error" ? " hit__tag--uncertain" : ""), tagText);
      head.appendChild(tag);
      card.appendChild(head);
      var oldP = el(doc, "p", "hit__old");
      oldP.appendChild(el(doc, "strong", "", "Old link: "));
      oldP.appendChild(el(doc, "code", "", r.old));
      card.appendChild(oldP);
      if (r.count && r.count > 1) card.appendChild(el(doc, "p", "hit__seen", "Seen " + r.count + " times in your text."));

      (r.links || []).forEach(function (link) {
        var row = el(doc, "div", "hit__link");
        row.appendChild(el(doc, "p", "hit__label", link.label + ":"));
        var code = el(doc, "code", "hit__url");
        var a = doc.createElement("a");
        a.setAttribute("href", link.url);
        a.setAttribute("target", "_blank");
        a.setAttribute("rel", "noopener");
        a.textContent = link.url;
        code.appendChild(a);
        row.appendChild(code);
        if (r.tryable && link.url === r.tryUrl) {
          var btn = el(doc, "button", "button button--quiet hit__try", "Try it");
          btn.setAttribute("type", "button");
          var out = el(doc, "p", "hit__result");
          out.setAttribute("role", "status");
          out.setAttribute("aria-live", "polite");
          btn.setAttribute("aria-label", "Try the new link for " + (r.service || "this old link"));
          btn.addEventListener("click", function () { tryLink(link.url, out, btn); });
          row.appendChild(btn);
          row.appendChild(out);
        }
        card.appendChild(row);
      });

      (r.extraLinks || []).forEach(function (link) {
        var row = el(doc, "p", "hit__extra");
        var a = doc.createElement("a");
        a.setAttribute("href", link.url);
        a.setAttribute("target", "_blank");
        a.setAttribute("rel", "noopener");
        a.textContent = link.label;
        row.appendChild(a);
        card.appendChild(row);
      });

      card.appendChild(el(doc, "p", "hit__note", r.sentence));
      var src = el(doc, "p", "quote-line hit__source");
      src.appendChild(el(doc, "span", "", "Check it yourself: "));
      var srcLink = doc.createElement("a");
      srcLink.setAttribute("href", r.guideUrl || GUIDE);
      srcLink.setAttribute("target", "_blank");
      srcLink.setAttribute("rel", "noopener");
      srcLink.textContent = "USGS guide and page";
      src.appendChild(srcLink);
      card.appendChild(src);
      container.appendChild(card);
    });
  }

  function initFinder() {
    var form = document.getElementById("finder-form");
    var textarea = document.getElementById("code");
    var status = document.getElementById("finder-status");
    var resultsEl = document.getElementById("finder-results");
    if (!form || !textarea || !status || !resultsEl) return;
    form.addEventListener("submit", function (ev) {
      ev.preventDefault();
      var text = textarea.value;
      if (!text.trim()) {
        status.textContent = "Nothing to check. Paste an old link or a file of code.";
        resultsEl.textContent = "";
        return;
      }
      var results = convertText(text);
      if (!results.length) {
        status.textContent = "No old USGS water link found. Old links start with waterservices.usgs.gov, nwis.waterservices.usgs.gov or waterdata.usgs.gov.";
        resultsEl.textContent = "";
        return;
      }
      var mapped = 0, partial = 0, none = 0, errors = 0;
      results.forEach(function (r) {
        if (r.status === "mapped") mapped++;
        else if (r.status === "partial") partial++;
        else if (r.status === "none") none++;
        else errors++;
      });
      var parts = [];
      if (mapped) parts.push(mapped + " new link" + (mapped === 1 ? "" : "s") + " ready");
      if (partial) parts.push(partial + " partly converted");
      if (none) parts.push(none + " with no direct replacement found");
      if (errors) parts.push(errors + " not read");
      status.textContent = "Found " + results.length + " old link" + (results.length === 1 ? "" : "s") + ": " + parts.join(", ") + ".";
      renderResults(resultsEl, results, document);
    });
    textarea.addEventListener("keydown", function (ev) {
      if ((ev.ctrlKey || ev.metaKey) && ev.key === "Enter") {
        ev.preventDefault();
        if (typeof form.requestSubmit === "function") form.requestSubmit();
        else form.dispatchEvent(new Event("submit", { cancelable: true }));
      }
    });
  }

  if (typeof document !== "undefined" && document.getElementById && document.getElementById("finder-form")) {
    initFinder();
  }

  if (typeof window !== "undefined") {
    window.usgsConverter = {
      extractLinks: extractLinks,
      convertLink: convertLink,
      convertText: convertText,
      renderResults: renderResults,
      summarizeResponse: summarizeResponse,
      csvRows: csvRows,
      durationMs: durationMs,
      tryLink: tryLink
    };
  }
})();
