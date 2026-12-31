#!/usr/bin/env node
// Convert a base64 v2rayN-style subscription (ss:// / vless:// / vmess://)
// into one sing-box config with one mixed inbound per node, plus a list of
// `127.0.0.1:PORT` lines that can be appended to proxies.txt.
//
// Usage: PROXY_SUB_URL=... node tools/sub_to_singbox.js <config.json> <proxies-out.txt>

const fs = require('fs');
const crypto = require('crypto');
const axios = require('axios');

const BASE_PORT = Number(process.env.SINGBOX_BASE_PORT || 11001);
const NODE_LIMIT = Number(process.env.SINGBOX_NODE_LIMIT || 24);

function b64decode(s) {
    const normalized = String(s || '').trim().replace(/-/g, '+').replace(/_/g, '/');
    return Buffer.from(normalized, 'base64').toString('utf8');
}

function parseSs(link) {
    const body = link.slice('ss://'.length).split('#')[0];
    const at = body.lastIndexOf('@');
    if (at < 0) return null;
    const userinfo = body.slice(0, at);
    const hostpart = body.slice(at + 1).split('?')[0].split('/')[0];
    let creds;
    try {
        creds = b64decode(decodeURIComponent(userinfo));
        if (!creds.includes(':')) creds = decodeURIComponent(userinfo);
    } catch (e) {
        creds = decodeURIComponent(userinfo);
    }
    const sep = creds.indexOf(':');
    if (sep <= 0) return null;
    const method = creds.slice(0, sep);
    const password = creds.slice(sep + 1);
    const colon = hostpart.lastIndexOf(':');
    if (colon <= 0) return null;
    const server = hostpart.slice(0, colon);
    const port = Number(hostpart.slice(colon + 1));
    if (!server || !Number.isInteger(port) || port <= 0) return null;
    return {
        type: 'shadowsocks',
        server,
        server_port: port,
        method,
        password
    };
}

function parseVless(link) {
    const u = new URL(link);
    const q = Object.fromEntries(u.searchParams.entries());
    const out = {
        type: 'vless',
        server: u.hostname,
        server_port: Number(u.port),
        uuid: decodeURIComponent(u.username)
    };
    if (!out.server || !out.server_port) return null;
    if (q.flow) out.flow = q.flow;
    if (q.security === 'tls' || q.security === 'reality') {
        const tls = { enabled: true, server_name: q.sni || u.hostname };
        if (q.security === 'tls') {
            if (q.alpn) tls.alpn = q.alpn.split(',');
            if (q.fp) tls.utls = { enabled: true, fingerprint: q.fp };
        }
        if (q.security === 'reality') {
            tls.utls = { enabled: true, fingerprint: q.fp || 'chrome' };
            tls.reality = { enabled: true, public_key: q.pbk || '', short_id: q.sid || '' };
        }
        out.tls = tls;
    }
    const t = q.type || 'tcp';
    if (t === 'ws') {
        const tr = { type: 'ws', path: q.path || '/' };
        if (q.host) tr.headers = { Host: q.host };
        out.transport = tr;
    } else if (t === 'grpc') {
        out.transport = { type: 'grpc', service_name: q.serviceName || '' };
    }
    return out;
}

function parseVmess(link) {
    let j;
    try {
        j = JSON.parse(b64decode(link.slice('vmess://'.length)));
    } catch (e) {
        return null;
    }
    if (!j || !j.add || !j.port || !j.id) return null;
    const out = {
        type: 'vmess',
        server: j.add,
        server_port: Number(j.port),
        uuid: j.id,
        security: j.scy || 'auto',
        alter_id: Number(j.aid || 0)
    };
    if (j.tls === 'tls' || j.tls === 'reality') {
        out.tls = { enabled: true, server_name: j.sni || j.host || j.add };
    }
    const net = j.net || 'tcp';
    if (net === 'ws') {
        out.transport = { type: 'ws', path: j.path || '/', headers: { Host: j.host || j.add } };
    } else if (net === 'grpc') {
        out.transport = { type: 'grpc', service_name: j.path || '' };
    }
    return out;
}

function parseLink(link) {
    try {
        if (link.startsWith('ss://')) return parseSs(link);
        if (link.startsWith('vless://')) return parseVless(link);
        if (link.startsWith('vmess://')) return parseVmess(link);
    } catch (e) {
        return null;
    }
    return null;
}

function shuffle(arr) {
    for (let i = arr.length - 1; i > 0; i--) {
        const j = crypto.randomInt(i + 1);
        [arr[i], arr[j]] = [arr[j], arr[i]];
    }
    return arr;
}

async function main() {
    const configPath = process.argv[2] || 'singbox-config.json';
    const proxiesPath = process.argv[3] || 'singbox-proxies.txt';
    const subUrl = process.env.PROXY_SUB_URL;
    const extraLinks = String(process.env.EXTRA_PROXY_LINKS || '')
        .split(/\r?\n/)
        .map((l) => l.trim())
        .filter(Boolean);

    let links = [];
    if (subUrl) {
        const resp = await axios.get(subUrl, {
            responseType: 'text',
            timeout: 60000,
            transformResponse: [(data) => data],
            headers: { 'User-Agent': 'v2rayN/6.0' }
        });
        const decoded = b64decode(resp.data);
        links = decoded.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
        console.log(`[sub_to_singbox] subscription links: ${links.length}`);
    } else {
        console.log('[sub_to_singbox] PROXY_SUB_URL is empty, skip subscription');
    }
    if (!subUrl && extraLinks.length === 0) {
        console.log('[sub_to_singbox] no proxy source configured, skip');
        return;
    }

    const nodes = [];
    for (const link of links) {
        const ob = parseLink(link);
        if (ob && ob.server && ob.server_port) nodes.push(ob);
    }
    console.log(`[sub_to_singbox] parsable nodes: ${nodes.length}`);

    // 额外手动指定的节点（EXTRA_PROXY_LINKS，一行一条，支持 ss/vless/vmess 链接）
    const extraNodes = [];
    for (const link of extraLinks) {
        const ob = parseLink(link);
        if (ob && ob.server && ob.server_port) extraNodes.push(ob);
    }
    if (extraLinks.length > 0) {
        console.log(`[sub_to_singbox] extra links: ${extraLinks.length}, parsed: ${extraNodes.length}`);
    }

    // 固定顺序（按 server:port 排序）：本地端口与节点一一对应，
    // proxy-cooldown.json 里按 127.0.0.1:PORT 保存的冷却记录跨运行仍然指向同一个节点。
    nodes.sort((a, b) => `${a.server}:${a.server_port}`.localeCompare(`${b.server}:${b.server_port}`));
    // 额外节点排最前面，NODE_LIMIT 截断时不会被丢掉
    const seenKeys = new Set();
    const ordered = [];
    for (const node of [...extraNodes, ...nodes]) {
        const key = `${node.server}:${node.server_port}`;
        if (seenKeys.has(key)) continue;
        seenKeys.add(key);
        ordered.push(node);
    }
    const chosen = ordered.slice(0, Math.max(1, NODE_LIMIT));

    const inbounds = [];
    const outbounds = [];
    const rules = [];
    const proxyLines = [];

    chosen.forEach((node, i) => {
        const port = BASE_PORT + i;
        const inTag = `in-${i}`;
        const outTag = `node-${i}`;
        inbounds.push({ type: 'mixed', listen: '127.0.0.1', listen_port: port, tag: inTag });
        outbounds.push({ ...node, tag: outTag });
        rules.push({ inbound: [inTag], action: 'route', outbound: outTag });
        proxyLines.push(`127.0.0.1:${port}`);
    });

    const config = {
        log: { level: 'warn' },
        inbounds,
        outbounds: [...outbounds, { type: 'direct', tag: 'direct' }],
        route: { rules, final: 'direct' }
    };

    fs.writeFileSync(configPath, JSON.stringify(config, null, 2));
    fs.writeFileSync(proxiesPath, proxyLines.join('\n') + '\n');
    console.log(`[sub_to_singbox] wrote ${configPath} with ${chosen.length} nodes, ports ${BASE_PORT}..${BASE_PORT + chosen.length - 1}`);
    console.log(`[sub_to_singbox] wrote ${proxiesPath} (${proxyLines.length} proxy lines)`);
}

main().catch((err) => {
    console.error('[sub_to_singbox] failed:', err.message);
    process.exit(1);
});
