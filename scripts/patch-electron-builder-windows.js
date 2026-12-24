import fs from 'node:fs'
import path from 'node:path'

const target = path.resolve(
  'node_modules/app-builder-lib/out/targets/nsis/NsisTarget.js',
)

const original = `            const wineVm = new WineVm_1.WineVmManager((_a = packager.config.toolsets) === null || _a === void 0 ? void 0 : _a.wine);
            await wineVm.exec(installerPath, [], { env: { __COMPAT_LAYER: "RunAsInvoker" } });`

const fallback = `            try {
                await nsisUtil_1.UninstallerReader.exec(installerPath, uninstallerPath);
            }
            catch (error) {
                builder_util_1.log.warn(\`Unable to extract NSIS uninstaller without execution: \${error.message}\`);
                throw error;
            }`

if (!fs.existsSync(target)) {
  throw new Error(`Electron Builder target not found: ${target}`)
}

const source = fs.readFileSync(target, 'utf8')
if (source.includes(fallback)) {
  console.log('Electron Builder Windows NSIS fallback already installed.')
} else if (source.includes(original)) {
  fs.writeFileSync(target, source.replace(original, fallback))
  console.log('Installed Electron Builder Windows NSIS PE fallback.')
} else {
  throw new Error('Electron Builder NSIS implementation does not match the supported fallback pattern.')
}
