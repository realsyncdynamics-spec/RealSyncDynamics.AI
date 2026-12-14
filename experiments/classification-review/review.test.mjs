import { test } from 'node:test';
import assert from 'node:assert/strict';
import { reviewClassification } from './review.mjs';

function runChecks(review,check) {
  const good={choice:"appointment",route:"auto",abstain:false,unbound:false,prediction_set:["appointment"]};
  check("valid singleton only suggests a category",review(good).route==="suggestion"&&review(good).category==="appointment");
  check("all four known categories supported",["appointment","billing","sales","support"].every(choice=>review({...good,choice,prediction_set:[choice]}).category===choice));
  check("abstention escalates",review({...good,abstain:true}).reason==="abstained");
  check("unbound escalates",review({...good,unbound:true}).reason==="out_of_distribution");
  check("provider review route escalates",review({...good,route:"review"}).reason==="uncertain");
  check("ambiguous set escalates",review({...good,prediction_set:["appointment","sales"]}).reason==="uncertain");
  check("other escalates",review({...good,choice:"other",prediction_set:["other"]}).reason==="other");
  check("malformed fields fail closed",[null,[],{}, {...good,route:"execute"}, {...good,abstain:"false"}, {...good,unbound:undefined}, {...good,prediction_set:[]}, {...good,prediction_set:["sales"]}, {...good,prediction_set:["appointment","appointment"]}, {...good,prediction_set:new Array(1)}, {...good,choice:"__proto__"}].every(x=>review(x).reason==="invalid_result"));
  check("high confidence cannot override abstention",review({...good,abstain:true,answer_confidence:1}).route==="review");
  check("provider action fields cannot authorize execution",JSON.stringify(review({...good,execute:true,action:"refund"}))===JSON.stringify(review(good)));
}

runChecks(reviewClassification, (name, passed) => test(name, () => assert.equal(passed, true)));
