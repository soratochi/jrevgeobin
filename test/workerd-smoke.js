import {createReverseGeocoder, formatMachiazaId} from "./src/index.js";
import data from "./jrev.bin";

export default {
  test() {
    const geo = createReverseGeocoder(data, {verifyChecksum:true});
    const hit = geo.lookup(35.68,139.76);
    if (geo.metadata.pointCount !== 183387 || hit.lgCode !== "131016" ||
        formatMachiazaId(hit.machiazaId) !== "0031000") throw Error("national lookup");
    const out = {};
    const options={maxDistanceMeters:200000,maxCandidates:16,ambiguityMarginMeters:50000};
    geo.lookupInto(35.68,139.76,out,options);
    if (!out.candidatesTruncated || out.matchLevel !== "none" || out.status !== "ambiguous")
      throw Error("wide margin");
    geo.lookupInto(NaN,139.76,out);
    if(out.status!=="invalid_input" || out.candidatesTruncated || out.ambiguous)
      throw Error("stale output");
  }
};
