import assert from "node:assert/strict";
import { test } from "node:test";
import { CalcError, evaluate, formatResult } from "./calc";

const calc = (s: string) => formatResult(evaluate(s));

test("opérations de base et priorités", () => {
  assert.equal(calc("1 + 2 * 3"), "7");
  assert.equal(calc("(1 + 2) * 3"), "9");
  assert.equal(calc("10 / 4"), "2.5");
  assert.equal(calc("10 % 3"), "1");
  assert.equal(calc("2 ^ 3 ^ 2"), "512");
  assert.equal(calc("-2 ^ 2"), "-4");
  assert.equal(calc("2 ^ -1"), "0.5");
  assert.equal(calc("--3"), "3");
  assert.equal(calc("6 × 7"), "42");
  assert.equal(calc("8 ÷ 2"), "4");
  assert.equal(calc("3 x 4"), "12");
  assert.equal(calc("2**10"), "1024");
  assert.equal(calc("1,5 + 1"), "2.5");
  assert.equal(calc("0.1 + 0.2"), "0.3");
  assert.equal(calc("1e3 + 1"), "1001");
});

test("fonctions, constantes et multiplication implicite", () => {
  assert.equal(calc("sqrt(16)"), "4");
  assert.equal(calc("sqrt 16"), "4");
  assert.equal(calc("abs(-5)"), "5");
  assert.equal(calc("log(1000)"), "3");
  assert.equal(calc("ln(e)"), "1");
  assert.equal(calc("sin(0) + cos(0)"), "1");
  assert.equal(calc("2pi"), formatResult(2 * Math.PI));
  assert.equal(calc("2(3+1)"), "8");
  assert.equal(calc("(2)(3)"), "6");
  assert.equal(calc("5!"), "120");
  assert.equal(calc("tan(0)"), "0");
});

test("erreurs", () => {
  for (const bad of ["", "1 / 0", "5 % 0", "sqrt(-1)", "log(0)", "foo(2)", "(1 + 2", "1 + 2)", "1 +", "2 $ 3", "1..2", "(-1)!", "171!", "*3"]) {
    assert.throws(() => evaluate(bad), CalcError, bad);
  }
  assert.throws(() => evaluate("(".repeat(100) + "1" + ")".repeat(100)), CalcError);
  assert.throws(() => evaluate("1+".repeat(200) + "1"), CalcError);
  assert.throws(() => evaluate("10^400"), CalcError);
});
