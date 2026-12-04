import { SabrStream } from 'googlevideo/sabr-stream';
import { buildSabrFormat, EnabledTrackTypes } from 'googlevideo/utils';
import { Constants, Innertube, Platform, type Types } from 'youtubei.js';

let shimApplied = false;

/** Sets up the youtubei.js n/sig decipher evaluator only when SABR is needed. */
export function ensureYouTubePlatformShim(): void {
  if (shimApplied) return;
  shimApplied = true;
  Platform.shim.eval = async (
    data: Types.BuildScriptResult,
    env: Record<string, Types.VMPrimative>
  ) => {
    const properties: string[] = [];
    if (env.n) properties.push(`n: exportedVars.nFunction("${env.n}")`);
    if (env.sig) properties.push(`sig: exportedVars.sigFunction("${env.sig}")`);
    const code = `${data.output}\nreturn { ${properties.join(', ')} }`;
    return new Function(code)();
  };
}

export { buildSabrFormat, Constants, EnabledTrackTypes, Innertube, Platform, SabrStream, type Types };
