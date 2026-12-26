import { describe, expect, it } from 'vitest';
import { evaluate, fieldsOf, FormulaError, tokenize, type FValue } from '../src/lib/formula';

const fields: Record<string, FValue> = {
  Pages: 502, Read: 288, Status: 'Reading', Done: false, Title: 'The Overstory', 'Pages left': 214, Started: new Date(2026, 11, 2), Finished: new Date(2026, 11, 20),
  Empty: null, Tags: ['Fiction', 'Trees'],
};
const env = {
  field: (name: string) => {
    const k = Object.keys(fields).find((x) => x.toLowerCase() === name.toLowerCase());
    if (!k) throw new FormulaError(`There's no field called “${name}”`);
    return fields[k];
  },
  now: () => new Date(2026, 11, 18, 9, 30),
};
const ev = (src: string) => evaluate(src, env);
const err = (src: string) => { try { ev(src); } catch (e) { if (e instanceof FormulaError) return e.message; throw e; } return 'no error'; };

describe('formulas', () => {
  it('does arithmetic with the usual precedence, and reads fields by name', () => {
    expect(ev('1 + 2 * 3')).toBe(7);
    expect(ev('(1 + 2) * 3')).toBe(9);
    expect(ev('10 % 4 - -1')).toBe(3);
    expect(ev('Pages - Read')).toBe(214);
    expect(ev('pages - read')).toBe(214);
    expect(ev('prop("Pages left") / 2')).toBe(107);
    expect(ev('7 ÷ 2 × 2 − 1')).toBe(6);
    expect(ev('0.1 + 0.2')).toBeCloseTo(0.3);
    expect(ev('1.5e2')).toBe(150);
  });

  it('compares, combines with and/or/not, and picks with if()', () => {
    expect(ev('if(Status == "Done", 0, Pages - Read)')).toBe(214);
    expect(ev('if(Status = "Reading", "yes", "no")')).toBe('yes');
    expect(ev('Pages > 500 and not Done')).toBe(true);
    expect(ev('Pages < 100 or Status != "Reading"')).toBe(false);
    expect(ev('!Done && true')).toBe(true);
    expect(ev('"b" > "a"')).toBe(true);
    expect(ev('Empty == ""')).toBe(true);
    expect(ev('Finished > Started')).toBe(true);
    // Only the branch taken is worked out.
    expect(ev('if(true, 1, Nope)')).toBe(1);
  });

  it('has number, text, date and empty functions', () => {
    expect(ev('round(2.345, 2)')).toBe(2.35);
    expect(ev('round(2.5)')).toBe(3);
    expect(ev('floor(2.7) + ceil(2.1) + abs(-3)')).toBe(8);
    expect(ev('min(4, Pages, 2) + max(1, 9)')).toBe(11);
    expect(ev('concat(Title, " – ", Pages)')).toBe('The Overstory – 502');
    expect(ev('"a" + 1')).toBe('a1');
    expect(ev('length(Title) + length(Tags)')).toBe(15);
    expect(ev('upper("x") + lower("Y")')).toBe('Xy');
    expect(ev('contains(Title, "over")')).toBe(true);
    expect(ev('contains(Tags, "trees")')).toBe(true);
    expect(ev('empty(Empty) and not empty(Title)')).toBe(true);
    expect(ev('dateBetween(Finished, Started, "days")')).toBe(18);
    expect(ev('dateBetween(Started, Finished, "weeks")')).toBe(-2);
    expect(ev('dateBetween(now(), Started, "hours")')).toBe(16 * 24 + 9);
    expect(ev('dateBetween(Finished, Started, "months")')).toBe(0);
    expect((ev('now()') as Date).getDate()).toBe(18);
    expect(ev('format(Pages) + "p"')).toBe('502p');
    expect(ev('toNumber("12") + 1')).toBe(13);
  });

  it('explains what it can\'t do, quietly, instead of failing', () => {
    expect(err('Pgs + 1')).toBe('There\'s no field called “Pgs”');
    expect(err('Pages - Title')).toMatch(/Expected a number/);
    expect(err('1 / 0')).toBe('Division by zero');
    expect(err('nope(1)')).toBe('There\'s no function called nope()');
    expect(err('if(1, 2)')).toBe('if() takes 3 values');
    expect(err('(1 + 2')).toMatch(/Expected “\)”/);
    expect(err('1 +')).toBe('The formula ends too soon');
    expect(err('"open')).toMatch(/closing quote/);
    expect(err('')).toBe('Empty formula');
    expect(err('1 2')).toBe('Unexpected “2”');
    expect(err('prop(Pages)')).toMatch(/prop\(\) takes a field name/);
    expect(err('dateBetween(Finished, Started, "fortnights")')).toMatch(/can count/);
    expect(err('Pages # 2')).toBe('Unexpected “#”');
  });

  it('never runs code: there is nothing to reach but fields and its own functions', () => {
    expect(err('constructor')).toBe('There\'s no field called “constructor”');
    expect(err('constructor("return 1")()')).toMatch(/no function called constructor|Unexpected/);
    expect(err('__proto__')).toMatch(/no field/);
    expect(err('eval("1")')).toBe('There\'s no function called eval()');
  });

  it('lists the fields a formula reads, and colours its parts', () => {
    expect(fieldsOf('if(Status == "Done", 0, Pages - prop("Pages left"))')).toEqual(['Status', 'Pages', 'Pages left']);
    expect(fieldsOf('1 +')).toEqual([]);
    expect(tokenize('round(Pages, 1)').map((t) => t.kind)).toEqual(['fn', 'punc', 'name', 'punc', 'space', 'num', 'punc']);
    expect(tokenize('a "b').map((t) => t.kind)).toEqual(['name', 'space', 'bad']);
  });
});
