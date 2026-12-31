const assert = require('assert');
const { execFileSync } = require('child_process');
const path = require('path');
const fs = require('fs');

function runCheck() {
    execFileSync(process.execPath, ['--check', '../proxy_runner.js'], { cwd: __dirname, stdio: 'pipe' });
    execFileSync(process.execPath, ['--check', '../action_renew.js'], { cwd: __dirname, stdio: 'pipe' });
}

function safeRequire() {
    const proxyPath = path.join(__dirname, '..', 'proxy_runner.js');
    delete require.cache[require.resolve(proxyPath)];
    return require(proxyPath);
}

function tests() {
    const mod = safeRequire();
    assert.strictEqual(typeof mod.parseProxyLine, 'function');
    assert.strictEqual(typeof mod.buildHttpProxy, 'function');
    assert.strictEqual(typeof mod.maskProxyUrl, 'function');
    assert.strictEqual(typeof mod.emitGithubMask, 'function');
    assert.strictEqual(typeof mod.loadProxies, 'function');
    assert.strictEqual(typeof mod.selectRandomProxy, 'function');
    assert.strictEqual(typeof mod.buildProxyCandidateQueue, 'function');
    assert.strictEqual(typeof mod.getMaxProxyAttempts, 'function');
    assert.strictEqual(typeof mod.calculateCooldownUntil, 'function');
    assert.strictEqual(typeof mod.loadCooldowns, 'function');
    assert.strictEqual(typeof mod.isRealProxyNetworkFailure, 'function');
    assert.strictEqual(typeof mod.isCaptchaProxyFailure, 'function');
    assert.strictEqual(typeof mod.isProxyRotationFailure, 'function');
    assert.strictEqual(typeof mod.proxyKey, 'function');
    assert.strictEqual(typeof mod.safeProxyId, 'function');

    const samples = [
        {
            line: '1.2.3.4:8080:user:password',
            expect: { ip: '1.2.3.4', port: '8080', username: 'user', password: 'password', valid: true }
        },
        {
            line: 'http://user:pass@1.2.3.4:8080',
            expect: { ip: '1.2.3.4', port: '8080', username: 'user', password: 'pass', valid: true }
        },
        {
            line: 'http://user:pass@host:8080:garbage',
            expect: { valid: false, reason: 'invalid_url_format' }
        },
        {
            line: 'http://user:pa%40ss@host:8080',
            expect: { ip: 'host', port: '8080', username: 'user', password: 'pa@ss', valid: true }
        },
        {
            line: '1.2.3.4:8080',
            expect: { ip: '1.2.3.4', port: '8080', username: '', password: '', valid: true }
        },
        {
            line: 'host:80',
            expect: { ip: 'host', port: '80', username: '', password: '', valid: true }
        },
        {
            line: 'Proxy.EXAMPLE.com:8080:user:pass',
            expect: { ip: 'proxy.example.com', port: '8080', username: 'user', password: 'pass', valid: true }
        },
        {
            line: '1.2.3.4:0',
            expect: { valid: false, reason: 'invalid_port:0' }
        },
        {
            line: '1.2.3.4:65536',
            expect: { valid: false, reason: 'invalid_port:65536' }
        },
        {
            line: '1.2.3.4:1e3',
            expect: { valid: false, reason: 'invalid_port:1e3' }
        },
        {
            line: '1.2.3.4:0x50',
            expect: { valid: false, reason: 'invalid_port:0x50' }
        },
        {
            line: '1.2.3.4:+8080',
            expect: { valid: false, reason: 'invalid_port:+8080' }
        },
        {
            line: 'abc:def',
            expect: { valid: false, reason: 'invalid_port:def' }
        },
        {
            line: '1.2.3.4:8080:user',
            expect: { valid: false, reason: 'invalid_field_count:3' }
        },
        {
            line: '1.2.3.4:8080:user:pa@ss',
            expect: { ip: '1.2.3.4', port: '8080', username: 'user', password: 'pa@ss', valid: true }
        },
        {
            line: '',
            expect: { valid: false, reason: 'empty_or_comment' }
        },
        {
            line: '# comment',
            expect: { valid: false, reason: 'empty_or_comment' }
        },
        {
            line: '1.2.3.4:8080::password',
            expect: { valid: false, reason: 'invalid_credentials' }
        },
        {
            line: '1.2.3.4:8080:username:',
            expect: { valid: false, reason: 'invalid_credentials' }
        },
        {
            line: '1.2.3.4:8080::',
            expect: { valid: false, reason: 'invalid_credentials' }
        },
        {
            line: 'user1:8080:pass@host:3128',
            expect: { ip: 'user1', port: '8080', username: 'pass@host', password: '3128', valid: true }
        },
        {
            line: 'user:pass@host:8080',
            expect: { valid: false, reason: 'invalid_field_count:3' }
        },
        {
            line: 'proxy:8080:user:pa@ss',
            expect: { ip: 'proxy', port: '8080', username: 'user', password: 'pa@ss', valid: true }
        },
        {
            line: 'bad host:8080',
            expect: { valid: false, reason: 'invalid_host' }
        },
        {
            line: 'foo@bar:8080',
            expect: { valid: false, reason: 'invalid_host' }
        },
        {
            line: 'bad%host:8080',
            expect: { ip: 'bad%host', port: '8080', username: '', password: '', valid: true, builds: false }
        },
        {
            line: '1.2.3.4:8080:user:pa@ss:one:two',
            expect: { ip: '1.2.3.4', port: '8080', username: 'user', password: 'pa@ss:one:two', valid: true }
        },
    ];

    for (const sample of samples) {
        const parsed = mod.parseProxyLine(sample.line);
        assert.strictEqual(parsed.valid, sample.expect.valid, `valid mismatch: ${sample.line}`);
        assert.strictEqual(parsed.reason, sample.expect.reason, `reason mismatch: ${sample.line}`);
        assert.strictEqual(parsed.ip, sample.expect.ip, `ip mismatch: ${sample.line}`);
        assert.strictEqual(parsed.port, sample.expect.port, `port mismatch: ${sample.line}`);
        assert.strictEqual(parsed.username, sample.expect.username, `username mismatch: ${sample.line}`);
        assert.strictEqual(parsed.password, sample.expect.password, `password mismatch: ${sample.line}`);
        if (parsed.valid) {
            const built = mod.buildHttpProxy(parsed);
            if (sample.expect.builds === false) {
                assert.strictEqual(built, null, `build should reject: ${sample.line}`);
                continue;
            }
            assert.strictEqual(built, `http://${parsed.username ? `${encodeURIComponent(parsed.username)}:${encodeURIComponent(parsed.password)}@` : ''}${parsed.ip}:${parsed.port}`);
            assert.strictEqual(mod.proxyKey(parsed), `${parsed.ip}:${parsed.port}`);
            assert.strictEqual(mod.safeProxyId(parsed), `${parsed.ip}:${parsed.port}`);
        }
    }

    const masked = mod.maskProxyUrl('http://myuser:mypass@1.2.3.4:8080');
    assert.ok(!masked.includes('myuser'), 'masked url must not include username');
    assert.ok(!masked.includes('mypass'), 'masked url must not include password');

    const maskedDefaultPort = mod.maskProxyUrl('http://myuser:mypass@host:80');
    assert.strictEqual(maskedDefaultPort, 'http://***:***@host:80');

    assert.strictEqual(
        mod.buildHttpProxy({ valid: true, ip: 'foo@bar', port: '8080', username: '', password: '' }),
        null,
        'host containing @ must not be reinterpreted as URL credentials'
    );

    const retryAttempt = {
        attempt: 1,
        code: 42,
        status: 'login_captcha_required',
        message: 'Turnstile adapter error',
        screenshotPath: 'screenshots/retry.png',
        htmlPath: 'screenshots/retry.html',
        accounts: [{ status: 'login_captcha_required' }]
    };
    const notReadyAttempt = {
        attempt: 2,
        code: 3,
        status: 'not_ready',
        message: "You can't renew your server yet",
        screenshotPath: 'screenshots/not_ready_after_2.png',
        htmlPath: 'screenshots/not_ready_after_2.html',
        accounts: [{ status: 'not_ready' }]
    };
    const notReadySummary = mod.buildFinalSummary(0, notReadyAttempt, [retryAttempt, notReadyAttempt]);
    assert.strictEqual(notReadySummary.status, 'not_ready');
    assert.strictEqual(notReadySummary.screenshotPath, 'screenshots/not_ready_after_2.png');
    assert.ok(mod.formatFinalNotification(notReadySummary).includes('最终状态：not_ready'));
    assert.ok(!mod.formatFinalNotification(notReadySummary).includes('retry.png'));

    const successAttempt = {
        ...notReadyAttempt,
        code: 0,
        status: 'success',
        screenshotPath: 'screenshots/success_after_2.png',
        accounts: [{ status: 'success' }]
    };
    const successSummary = mod.buildFinalSummary(0, successAttempt, [retryAttempt, successAttempt]);
    assert.strictEqual(successSummary.status, 'success');
    assert.strictEqual(successSummary.screenshotPath, 'screenshots/success_after_2.png');

    const proxyFailureAttempts = Array.from({ length: 10 }, (_, index) => ({
        attempt: index + 1,
        proxy: `proxy-${index + 1}`,
        code: 42,
        status: 'proxy_retry',
        message: 'network failure',
        screenshotPath: `screenshots/retry-${index + 1}.png`,
        accounts: []
    }));
    assert.strictEqual(mod.isRealProxyNetworkFailure(proxyFailureAttempts[0]), true);
    assert.strictEqual(mod.isRealProxyNetworkFailure({ ...proxyFailureAttempts[0], status: 'login_captcha_required' }), false);
    assert.strictEqual(mod.isCaptchaProxyFailure({ ...proxyFailureAttempts[0], status: 'login_captcha_required' }), true);
    assert.strictEqual(mod.isCaptchaProxyFailure(proxyFailureAttempts[0]), false);
    assert.strictEqual(mod.isProxyRotationFailure({ ...proxyFailureAttempts[0], status: 'login_captcha_required' }), true);
    assert.strictEqual(mod.isProxyRotationFailure(proxyFailureAttempts[0]), true);
    assert.strictEqual(mod.isProxyRotationFailure({ ...proxyFailureAttempts[0], code: 1, status: 'error' }), false);
    const directNotReady = {
        attempt: 11,
        proxy: 'direct',
        directFallback: true,
        code: 3,
        status: 'not_ready',
        message: 'not ready',
        screenshotPath: 'screenshots/direct-not-ready.png',
        accounts: [{ status: 'not_ready' }]
    };
    const directSummary = mod.buildFinalSummary(0, directNotReady, [...proxyFailureAttempts, directNotReady], 10);
    const directMessage = mod.formatFinalNotification(directSummary);
    assert.strictEqual(directSummary.proxyAttempts, 10);
    assert.strictEqual(directSummary.directFallbackAttempted, true);
    assert.strictEqual(directSummary.totalAttempts, 11);
    assert.ok(directMessage.includes('代理尝试：10/10'));
    assert.ok(directMessage.includes('直连 fallback：已执行'));
    assert.ok(!directMessage.includes('11/10'));

    const directFailure = { ...directNotReady, code: 1, status: 'error', message: 'direct failed' };
    const directFailureSummary = mod.buildFinalSummary(1, directFailure, [...proxyFailureAttempts, directFailure], 10);
    assert.ok(mod.formatFinalNotification(directFailureSummary).includes('直连 fallback：失败'));

    const exhaustedAttempts = [
        retryAttempt,
        { ...retryAttempt, attempt: 2, screenshotPath: 'screenshots/retry-2.png' },
        { ...retryAttempt, attempt: 3, screenshotPath: 'screenshots/retry-3.png' },
        { ...retryAttempt, attempt: 4, screenshotPath: 'screenshots/retry-4.png' },
        { ...retryAttempt, attempt: 5, screenshotPath: 'screenshots/retry-5.png' }
    ];
    const exhaustedSummary = mod.buildFinalSummary(1, exhaustedAttempts[exhaustedAttempts.length - 1], exhaustedAttempts);
    assert.strictEqual(exhaustedSummary.status, 'proxy_exhausted');
    assert.strictEqual(exhaustedSummary.screenshotPath, 'screenshots/retry-5.png');

    const fatalSummary = mod.buildFinalSummary(1, {
        code: 1,
        status: 'error',
        message: 'fatal error',
        screenshotPath: null,
        accounts: []
    }, []);
    assert.strictEqual(fatalSummary.screenshotPath, null);
    assert.ok(mod.formatFinalNotification(fatalSummary).includes('最终状态：error'));

    const localMaskOutput = [];
    mod.emitGithubMask('http://user:pass@host:8080', { GITHUB_ACTIONS: 'false' }, line => localMaskOutput.push(line));
    assert.deepStrictEqual(localMaskOutput, [], 'local runs must not print GitHub mask commands');
    mod.emitGithubMask('http://user:pass@host:8080', { GITHUB_ACTIONS: 'true' }, line => localMaskOutput.push(line));
    assert.deepStrictEqual(localMaskOutput, ['::add-mask::http://user:pass@host:8080']);

    const selected = mod.selectRandomProxy([mod.parseProxyLine('1.2.3.4:8080:user:pass')], {});
    assert.ok(selected, 'selectRandomProxy should return parsed object');
    assert.strictEqual(selected.username, 'user', 'selected parsed should preserve username');

    const queueProxies = [
        mod.parseProxyLine('1.1.1.1:8080:user:pass'),
        mod.parseProxyLine('2.2.2.2:8080:user:pass'),
        mod.parseProxyLine('1.1.1.1:8080:user:pass')
    ];
    const queue = mod.buildProxyCandidateQueue(queueProxies, {
        '2.2.2.2:8080': { until: Math.floor(Date.now() / 1000) + 3600 }
    }, new Set(['3.3.3.3:8080']));
    assert.deepStrictEqual(queue.map(item => mod.proxyKey(item)), ['1.1.1.1:8080']);
    assert.strictEqual(mod.getMaxProxyAttempts(10, null), 10);
    assert.strictEqual(mod.getMaxProxyAttempts(10, 4), 4);

    // 26 小时冷却应跨过次日，且过期前不能重新进入候选队列。
    const cooldownStart = Math.floor(new Date('2026-07-24T02:00:00.000Z').getTime() / 1000);
    assert.strictEqual(
        mod.calculateCooldownUntil(cooldownStart) - cooldownStart,
        26 * 60 * 60
    );
    assert.strictEqual(
        new Date(mod.calculateCooldownUntil(cooldownStart) * 1000).toISOString(),
        '2026-07-25T04:00:00.000Z'
    );
    const restoredCooldowns = {
        '4.4.4.4:8080': { until: Math.floor(Date.now() / 1000) + 3600, reason: 'restored' }
    };
    const restoredQueue = mod.buildProxyCandidateQueue([
        mod.parseProxyLine('4.4.4.4:8080:user:pass'),
        mod.parseProxyLine('5.5.5.5:8080:user:pass')
    ], restoredCooldowns);
    assert.deepStrictEqual(restoredQueue.map(item => mod.proxyKey(item)), ['5.5.5.5:8080']);

    // 缓存恢复后仍按冷却状态过滤，而不是把已冷却代理重新放回随机池。
    const originalExistsSync = fs.existsSync;
    const originalReadFileSync = fs.readFileSync;
    fs.existsSync = target => target === path.join(process.cwd(), 'proxy-cooldown.json');
    fs.readFileSync = () => JSON.stringify(restoredCooldowns);
    try {
        assert.deepStrictEqual(mod.loadCooldowns(), restoredCooldowns);
    } finally {
        fs.existsSync = originalExistsSync;
        fs.readFileSync = originalReadFileSync;
    }

    // 10 条有效代理应在一个候选队列中完整遍历且不重复。
    const tenProxies = Array.from({ length: 10 }, (_, index) =>
        mod.parseProxyLine(`${index + 1}.${index + 1}.${index + 1}.${index + 1}:8080:user:pass`)
    );
    const tenQueue = mod.buildProxyCandidateQueue(tenProxies, {});
    assert.strictEqual(tenQueue.length, 10);
    assert.strictEqual(new Set(tenQueue.map(item => mod.proxyKey(item))).size, 10);

    // 总代理 10 条但冷却 8 条时，本轮最多只检查剩余 2 条。
    const cooledEight = Object.fromEntries(tenProxies.slice(0, 8).map(item => [
        mod.proxyKey(item),
        { until: Math.floor(Date.now() / 1000) + 3600, reason: 'restored' }
    ]));
    const twoQueue = mod.buildProxyCandidateQueue(tenProxies, cooledEight);
    assert.strictEqual(twoQueue.length, 2);
    assert.strictEqual(mod.getMaxProxyAttempts(twoQueue.length, null), 2);

    // loadProxies: no file → configured=false
    {
        const origExistsSync = fs.existsSync;
        fs.existsSync = () => false;
        try {
            const noFile = mod.loadProxies();
            assert.strictEqual(noFile.configured, false);
            assert.deepStrictEqual(noFile.valid, []);
            assert.strictEqual(noFile.invalidCount, 0);
        } finally {
            fs.existsSync = origExistsSync;
        }
    }

    // loadProxies: file with all invalid → configured=true, valid=[]
    {
        const origExistsSync = fs.existsSync;
        const origReadFileSync = fs.readFileSync;
        fs.existsSync = () => true;
        fs.readFileSync = () => '1.2.3.4:99999:user:pass\nbadline\nbad%host:8080\n';
        try {
            const allInvalid = mod.loadProxies();
            assert.strictEqual(allInvalid.configured, true);
            assert.deepStrictEqual(allInvalid.valid, []);
            assert.strictEqual(allInvalid.invalidCount, 3);
        } finally {
            fs.existsSync = origExistsSync;
            fs.readFileSync = origReadFileSync;
        }
    }

    // loadProxies: file with mix → configured=true, valid has good lines
    {
        const origExistsSync = fs.existsSync;
        const origReadFileSync = fs.readFileSync;
        fs.existsSync = () => true;
        fs.readFileSync = () => '1.2.3.4:8080:user:pass\nbadline\nbad%host:8080\n5.6.7.8:3128:u2:p2\n';
        try {
            const mixed = mod.loadProxies();
            assert.strictEqual(mixed.configured, true);
            assert.strictEqual(mixed.valid.length, 2);
            assert.strictEqual(mixed.invalidCount, 2);
        } finally {
            fs.existsSync = origExistsSync;
            fs.readFileSync = origReadFileSync;
        }
    }

    // loadProxies: preserves original line numbers (skipping blank/comment lines)
    {
        const origExistsSync = fs.existsSync;
        const origReadFileSync = fs.readFileSync;
        fs.existsSync = () => true;
        fs.readFileSync = () => '# header\n\n1.2.3.4:99999:u:p\n5.6.7.8:8080:u2:p2\n';
        try {
            const withHeader = mod.loadProxies();
            assert.strictEqual(withHeader.configured, true);
            assert.strictEqual(withHeader.valid.length, 1);
            assert.strictEqual(withHeader.invalidCount, 1);
            // The valid line is on original line 4 (after 2 header/blank lines)
            assert.strictEqual(withHeader.valid[0].lineNumber, 4);
        } finally {
            fs.existsSync = origExistsSync;
            fs.readFileSync = origReadFileSync;
        }
    }

    // buildChildEnv: null parsed clears all proxy env vars
    {
        const base = { ...process.env };
        base.HTTP_PROXY = 'http://old:proxy';
        base.HTTPS_PROXY = 'http://old:proxy';
        base.http_proxy = 'http://old:proxy';
        base.https_proxy = 'http://old:proxy';
        const cleaned = mod.buildChildEnv(null, base);
        assert.strictEqual(cleaned.HTTP_PROXY, undefined);
        assert.strictEqual(cleaned.HTTPS_PROXY, undefined);
        assert.strictEqual(cleaned.http_proxy, undefined);
        assert.strictEqual(cleaned.https_proxy, undefined);
    }

    // buildChildEnv: valid parsed sets all four proxy env vars and clears old lowercase
    {
        const base = { ...process.env };
        base.http_proxy = 'http://old:lower';
        base.https_proxy = 'http://old:lower';
        const cleaned = mod.buildChildEnv(mod.parseProxyLine('1.2.3.4:8080:user:pass'), base);
        assert.ok(cleaned.HTTP_PROXY.includes('1.2.3.4:8080'));
        assert.ok(cleaned.HTTPS_PROXY.includes('1.2.3.4:8080'));
        assert.ok(cleaned.http_proxy.includes('1.2.3.4:8080'));
        assert.ok(cleaned.https_proxy.includes('1.2.3.4:8080'));
    }

    // cookie expiry line (KATABUMP_COOKIES)
    const futureExp = Math.floor(Date.now() / 1000) + 5 * 24 * 3600;
    const cookieFuture = mod.formatCookieExpiryLine({ KATABUMP_COOKIES: JSON.stringify([{ name: 'katabump_s', value: 'x', expirationDate: futureExp }]) });
    assert.ok(cookieFuture && cookieFuture.includes('有效期至'), 'cookie expiry line for valid cookie');
    const cookieExpired = mod.formatCookieExpiryLine({ KATABUMP_COOKIES: JSON.stringify([{ name: 'katabump_s', value: 'x', expirationDate: Math.floor(Date.now() / 1000) - 60 }]) });
    assert.ok(cookieExpired && cookieExpired.includes('已过期'), 'cookie expiry line for expired cookie');
    const cookieSoon = mod.formatCookieExpiryLine({ KATABUMP_COOKIES: JSON.stringify([{ name: 'katabump_s', value: 'x', expirationDate: Math.floor(Date.now() / 1000) + 3600 }]) });
    assert.ok(cookieSoon && cookieSoon.includes('即将过期'), 'cookie expiry line for almost-expired cookie');
    assert.strictEqual(mod.formatCookieExpiryLine({}), null);
    assert.ok(mod.formatFinalNotification(notReadySummary).includes('最终状态：not_ready'));

    console.log('[proxy-runner tests] all tests passed');
}

try {
    runCheck();
    tests();
} catch (e) {
    console.error('[proxy-runner tests] failed:', e.message);
    process.exit(1);
}
