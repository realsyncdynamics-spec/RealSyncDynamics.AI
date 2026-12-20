// Original classification-result review experiment; no model, I/O or authorization.
const CATEGORIES = Object.freeze(["appointment","billing","sales","support","other"]);

export function reviewClassification(result) {
  const review = reason => ({route:"review",category:null,reason});
  if (!result || typeof result !== "object" || Array.isArray(result)) return review("invalid_result");
  const {choice,route,abstain,unbound,prediction_set}=result;
  if (!CATEGORIES.includes(choice) || !["auto","review"].includes(route) || typeof abstain!=="boolean" || typeof unbound!=="boolean" || !Array.isArray(prediction_set) || prediction_set.length<1 || prediction_set.length>CATEGORIES.length || Array.from(prediction_set).some(x=>!CATEGORIES.includes(x)) || new Set(prediction_set).size!==prediction_set.length || !prediction_set.includes(choice)) return review("invalid_result");
  if (abstain) return review("abstained");
  if (unbound) return review("out_of_distribution");
  if (route!=="auto" || prediction_set.length!==1) return review("uncertain");
  if (choice==="other") return review("other");
  return {route:"suggestion",category:choice,reason:"human_review_required"};
}
