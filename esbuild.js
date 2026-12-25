#!/usr/bin/env node
const { build } = require('esbuild');
const { execFileSync } = require('child_process');
const path = require('path');
const fs = require('fs');

// 路径配置
// 注意：本项目是「前后端合并」的单仓结构，上游 Sub-Store 源码在 prepare.sh 中
// 被 clone 到项目内部的 Sub-Store/ 目录（而非上一级的兄弟目录）。
const WORKERS_SRC = path.resolve(__dirname, 'src');
const ORIGINAL_SRC = path.resolve(__dirname, 'Sub-Store', 'backend', 'src');
const UPSTREAM_REPO = path.resolve(__dirname, 'Sub-Store');
const UPSTREAM_SHA_FILE = path.resolve(__dirname, '.upstream-sha');

/**
 * 校验 ../Sub-Store 的实际版本与 .upstream-sha 标记是否一致。
 *
 * 这是**本地开发**的护栏：本地构建直接读 ../Sub-Store/backend/src/，没有任何闸门，
 * 上游被 git pull 到新版本后，构建会静默使用新代码而标记仍是旧的，产物无法复现。
 *
 * CI 下默认跳过：sync-upstream.yml 里 .upstream-sha 的语义是「上次同步到哪个版本」，
 * 检出的上游必然更新（否则不会触发构建），构建时不一致正是正常状态，标记要到流程
 * 最后一步才更新。若确实想在 CI 强制校验，显式传 --strict。
 *
 * 默认仅警告，传 --strict 时失败。
 */
function checkUpstreamVersion() {
    const strict = process.argv.includes('--strict');

    if (process.env.CI && !strict) {
        console.log('[upstream] CI 环境，跳过 SHA 校验（同步流程中不一致属正常）');
        return;
    }

    if (!fs.existsSync(UPSTREAM_SHA_FILE)) return;

    const expected = fs.readFileSync(UPSTREAM_SHA_FILE, 'utf8').trim();
    if (!expected) return;

    let actual;
    try {
        actual = execFileSync('git', ['-C', UPSTREAM_REPO, 'rev-parse', 'HEAD'], {
            encoding: 'utf8',
            stdio: ['ignore', 'pipe', 'ignore'],
        }).trim();
    } catch (e) {
        // 上游不是 git 仓库（如 CI 用 tarball 展开），跳过校验
        return;
    }

    if (actual === expected) {
        console.log(`[upstream] SHA 一致: ${expected.slice(0, 8)}`);
        return;
    }

    const msg =
        `上游版本与 .upstream-sha 不一致\n` +
        `  .upstream-sha : ${expected.slice(0, 8)}\n` +
        `  ../Sub-Store  : ${actual.slice(0, 8)}\n` +
        `  产物将基于 ../Sub-Store 的实际代码构建，与标记版本不符。\n` +
        `  修正: cd ../Sub-Store && git checkout ${expected.slice(0, 8)}\n` +
        `  或更新标记: echo ${actual} > .upstream-sha`;

    if (strict) {
        console.error(`[upstream] ${msg}`);
        process.exit(1);
    }
    console.warn(`[upstream] 警告: ${msg}`);
}

/** 插件：路径别名解析 */
function resolveFile(basePath) {
    // 尝试加后缀
    for (const ext of ['.js', '.json']) {
        const full = basePath + ext;
        if (fs.existsSync(full) && fs.statSync(full).isFile()) {
            return full;
        }
    }
    // 尝试原始路径
    if (fs.existsSync(basePath) && fs.statSync(basePath).isFile()) {
        return basePath;
    }
    // 尝试目录 index
    if (fs.existsSync(basePath) && fs.statSync(basePath).isDirectory()) {
        const indexPath = path.join(basePath, 'index.js');
        if (fs.existsSync(indexPath)) {
            return indexPath;
        }
    }
    return null;
}

const aliasPlugin = {
    name: 'substore-alias',
    setup(build) {
        // 解析 @/ 导入
        build.onResolve({ filter: /^@\// }, (args) => {
            const relPath = args.path.slice(2); // strip "@/"

            // 优先 Workers 覆盖
            const workersResolved = resolveFile(path.join(WORKERS_SRC, relPath));
            if (workersResolved) return { path: workersResolved };

            // 回退到原始源码
            const originalResolved = resolveFile(path.join(ORIGINAL_SRC, relPath));
            if (originalResolved) return { path: originalResolved };

            console.warn(`[alias] Could not resolve: ${args.path}`);
            return null;
        });
    },
};

/** 插件：eval 重写 */
const evalRewritePlugin = {
    name: 'eval-rewrite',
    setup(build) {
        build.onLoad({ filter: /\.js$/ }, async (args) => {
            // 仅处理原始源码
            if (!args.path.startsWith(ORIGINAL_SRC)) return null;

            const original = fs.readFileSync(args.path, 'utf8');
            let contents = original;

            // eval(require) → require
            contents = contents.replace(
                /eval\((['"`])(require\((['"`])(.+?)\3\))\1\)/g,
                '$2',
            );

            // eval(process.env) → globalThis
            contents = contents.replace(
                /eval\((['"`])process\.env\.(\w+)\1\)/g,
                '(globalThis.__workerEnv?.$2)',
            );

            // eval(process.version)
            contents = contents.replace(
                /eval\((['"`])process\.version\1\)/g,
                '"workers"',
            );

            // eval(process.argv)
            contents = contents.replace(
                /eval\((['"`])process\.argv\1\)/g,
                '[]',
            );

            // eval(__filename)
            contents = contents.replace(
                /eval\((['"`])__filename\1\)/g,
                '"worker.js"',
            );

            // eval(__dirname)
            contents = contents.replace(
                /eval\((['"`])__dirname\1\)/g,
                '"/"',
            );

            // eval(typeof require)
            contents = contents.replace(
                /eval\((['"`])typeof require !== (['"`])undefined\2\1\)/g,
                'false',
            );

            // eval(typeof process)
            contents = contents.replace(
                /eval\((['"`])typeof process !== (['"`])undefined\2\1\)/g,
                'false',
            );

            if (args.path.endsWith(path.join('core', 'proxy-utils', 'processors', 'index.js'))) {
                contents = contents.replace(
                    /function createDynamicFunction\(name, script, \$arguments, \$options\) \{[\s\S]*?\n\}/,
                    `function createDynamicFunction(name, script, $arguments, $options) {
    const engine = globalThis.__workerEnv?.SCRIPT_ENGINE;
    if (engine === 'disabled' || engine === 'none') {
        throw new Error('Script Operator is disabled. Remove SCRIPT_ENGINE="disabled" from wrangler.toml [vars] to re-enable. Alternative: use built-in filters/operators, mihomo YAML patch, or an external trusted execution service.');
    }
    const { createScriptFunction } = require('@/vendor/quickjs-executor');
    return createScriptFunction(script, name, $arguments, $options);
}`,
                );
            }

            if (contents !== original) {
                return {
                    contents,
                    loader: 'js',
                };
            }

            return null;
        });
    },
};

/**
 * 插件：peggy 预编译（原地精准替换）
 *
 * 上游 peggy 文件形如：
 *   import peggy from 'peggy';
 *   const grammars = String.raw`...`;
 *   export function setXxx(...) {...}        // 可能被 parsers/index.js 具名导入
 *   export default function getParser() {
 *       const generated = peggy.generate(grammars);
 *       return { parse: (input) => generated.parse(input, { setXxx, ...helpers }) };
 *   }
 *
 * 旧实现把整个模块替换成一个只有 default 导出的模板，导致：
 *   1) 任何具名导出（如 setLoonInterfaceOption）丢失 → esbuild 报 No matching export；
 *   2) 传给 generated.parse 的辅助函数 options 全部丢失 → 运行期行为异常。
 *
 * 新实现只把 `peggy.generate(grammars)` 这一处调用替换为预编译产物构造式，
 * 其余源码（import、具名导出、辅助函数、parse options）原样保留。这样：
 *   - 上游新增导出 / 修改辅助函数都会自动跟随，无需改本插件；
 *   - 若上游文法写法变化导致提取失败，回退到原始源码（与 trojan-uri.js 一致），
 *     不会让构建硬失败。
 */
const peggyPrecompilePlugin = {
    name: 'peggy-precompile',
    setup(build) {
        const peggyDir = path.join(
            ORIGINAL_SRC,
            'core',
            'proxy-utils',
            'parsers',
            'peggy',
        );

        // 拦截 peggy 文法文件
        build.onLoad(
            { filter: /parsers[\\/]peggy[\\/].*\.js$/ },
            async (args) => {
                // 仅处理原始源码
                if (!args.path.startsWith(peggyDir)) return null;

                const source = fs.readFileSync(args.path, 'utf8');

                // 提取文法字符串
                const grammarMatch = source.match(
                    /const grammars\s*=\s*String\.raw`([\s\S]*?)`;/,
                );
                if (!grammarMatch) {
                    console.warn(
                        `[peggy-precompile] Could not find grammar in ${args.path}, 回退原始源码`,
                    );
                    return null;
                }

                // 定位 peggy.generate(grammars) 调用；定位不到就不动，安全回退
                const generateCall = /peggy\.generate\(\s*grammars\s*\)/;
                if (!generateCall.test(source)) {
                    console.warn(
                        `[peggy-precompile] Could not find generate call in ${args.path}, 回退原始源码`,
                    );
                    return null;
                }

                const grammar = grammarMatch[1];

                try {
                    const peggy = require('peggy');
                    // 生成解析器源码（commonjs，供构造式内 module.exports 使用）
                    const parserSource = peggy.generate(grammar, {
                        output: 'source',
                        format: 'commonjs',
                    });

                    // 预编译产物的构造式：语义等价于原 peggy.generate(grammars) 的返回值
                    const generatedExpr =
                        '(function() {\n' +
                        '            var module = { exports: {} };\n' +
                        '            var exports = module.exports;\n' +
                        '            ' + parserSource + '\n' +
                        '            return module.exports;\n' +
                        '        })()';

                    // 原地替换：只换 generate 调用，其余一切原样保留。
                    // 用函数形式替换，避免 parserSource 里的 $& / $' 被当成特殊替换模式。
                    const contents = source.replace(generateCall, () => generatedExpr);

                    console.log(
                        `[peggy-precompile] Pre-compiled in place: ${path.basename(args.path)}`,
                    );
                    return { contents, loader: 'js' };
                } catch (e) {
                    console.error(
                        `[peggy-precompile] Failed to compile ${path.basename(args.path)}: ${e.message}, 回退原始源码`,
                    );
                    return null; // 回退到原始处理
                }
            },
        );
    },
};

/** 插件：Node 模块存根 */
const nodeStubPlugin = {
    name: 'node-stub',
    setup(build) {
        // 存根 Node 专用模块
        const stubs = [
            'dotenv',
            'cron',
            'connect-history-api-fallback',
            'http-proxy-middleware',
            'body-parser',
            'express',
            '@maxmind/geoip2-node',
            'undici',
            'fetch-socks',
            'child_process',
            'stream/promises',
            'mime-types',
            // jsrsasign 必须存根：它在模块加载时（全局作用域）就生成随机数种子，
            // 而 Workers 禁止在全局作用域生成随机值 / 做异步 IO / 设置定时器，
            // 真实打包会导致 wrangler deploy 被服务端校验拒绝（code 10021）。
            // 代价：上游 utils/rs.js 的 generateFingerprint 不可用，节点设
            // ca-str/ca_str 时会抛错（既存问题，见 codemap 已知风险）。
            'jsrsasign',
            'fs',
            'path',
            'net',
            'tls',
            'http',
            'https',
            'os',
            'crypto',
            'dgram',
        ];

        for (const mod of stubs) {
            build.onResolve({ filter: new RegExp(`^${mod.replace(/[.*+?^${}()|[\]\\\/]/g, '\\$&')}$`) }, () => {
                return { path: mod, namespace: 'node-stub' };
            });
        }

        build.onLoad({ filter: /.*/, namespace: 'node-stub' }, (args) => {
            return {
                contents: `
                    module.exports = new Proxy({}, {
                        get(target, prop) {
                            if (prop === '__esModule') return false;
                            if (prop === 'default') return target;
                            return function() {
                                console.warn('[Workers stub] ${args.path}.' + prop + ' is not available in Workers');
                                return {};
                            };
                        }
                    });
                `,
                loader: 'js',
            };
        });
    },
};

!(async () => {
    console.log('Building Sub-Store Workers...');
    console.log(`Workers source: ${WORKERS_SRC}`);
    console.log(`Original source: ${ORIGINAL_SRC}`);

    checkUpstreamVersion();

    await build({
        entryPoints: [path.join(WORKERS_SRC, 'index.js')],
        bundle: true,
        minify: true,
        sourcemap: true,
        platform: 'browser', // Workers 运行时
        format: 'esm',
        target: 'es2022',
        outfile: path.join(__dirname, 'dist', 'worker.js'),
        plugins: [aliasPlugin, peggyPrecompilePlugin, evalRewritePlugin, nodeStubPlugin],
        loader: {
            '.wasm': 'copy',
        },
        assetNames: '[name]',
        define: {
            'process.env.NODE_ENV': '"production"',
        },
        external: [],
        nodePaths: [path.resolve(__dirname, 'node_modules')],
        // Workers 包体积限制
        logLevel: 'info',
    });

    const stats = fs.statSync(path.join(__dirname, 'dist', 'worker.js'));
    console.log(`\nOutput: dist/worker.js (${(stats.size / 1024).toFixed(1)} KB)`);
    console.log('Build complete!');
})().catch((e) => {
    console.error('Build failed:', e);
    process.exit(1);
});
