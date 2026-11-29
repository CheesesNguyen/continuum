import { describe, expect, test } from "vitest";
import { diffContracts } from "../../src/diff/diff.ts";
import type { Contract } from "../../src/schemas/contract.ts";
import type { AcceptanceCriterion } from "../../src/schemas/ears.ts";
import type { Field } from "../../src/schemas/field.ts";
import type { Message } from "../../src/schemas/message.ts";

// diffContracts matches Contract items by ID and names the changed parts (P1-18, CTRT-08).

type Requirement = Contract["requirements"][number];
type OpenQuestion = Contract["openQuestions"][number];
type Support = Contract["supportingMaterial"][number];

const AC: AcceptanceCriterion = {
  id: "REQ-001.AC-01",
  pattern: "event",
  trigger: "the user submits an email",
  response: "send MSG-001",
  messages: ["MSG-001", "MSG-002"],
  provenance: "stated",
};

const FIELD: Field = {
  id: "REQ-001.FLD-01",
  name: "Email",
  type: "email",
  mandatory: true,
  limits: { maxLength: 255 },
  format: "none",
  default: "none",
  provenance: "stated",
};

const REQUIREMENT: Requirement = {
  id: "REQ-001",
  kind: "story",
  story: { who: "a user", what: "reset a password", why: "regain access" },
  priority: "P1",
  independentTest: "Reset and sign in",
  provenance: "stated",
  fields: [FIELD],
  acceptanceCriteria: [AC],
};

const EMAIL: Message = {
  id: "MSG-001",
  kind: "email",
  to: "the user",
  subject: "Reset",
  body: "Click",
  provenance: "stated",
};
const ERROR: Message = {
  id: "MSG-002",
  kind: "error",
  text: "Unknown email",
  provenance: "stated",
};
const SUPPORT: Support = {
  id: "SUP-001",
  kind: "link",
  title: "Mockups",
  ref: "https://x.example/a",
};
const QUESTION: OpenQuestion = {
  id: "OQ-001",
  kind: "question",
  question: "How long?",
  relatesTo: ["REQ-001", "REQ-001.AC-01"],
};

const base: Contract = {
  schemaVersion: 1,
  feature: { id: "alpha", title: "Alpha", summary: "What alpha does" },
  requirements: [REQUIREMENT],
  messages: [EMAIL, ERROR],
  supportingMaterial: [SUPPORT],
  openQuestions: [QUESTION],
};

/** `base` with its one Requirement, AC, Field, Messages, Support or Question replaced. */
function contractWith(parts: {
  requirement?: Partial<Requirement>;
  ac?: AcceptanceCriterion;
  field?: Field;
  email?: Message;
  error?: Message;
  support?: Support;
  question?: OpenQuestion;
  feature?: Contract["feature"];
}): Contract {
  const requirement: Requirement = {
    ...REQUIREMENT,
    fields: [parts.field ?? FIELD],
    acceptanceCriteria: [parts.ac ?? AC],
    ...parts.requirement,
  };
  return {
    ...base,
    feature: parts.feature ?? base.feature,
    requirements: [requirement],
    messages: [parts.email ?? EMAIL, parts.error ?? ERROR],
    supportingMaterial: [parts.support ?? SUPPORT],
    openQuestions: [parts.question ?? QUESTION],
  };
}

/** A copy of `value` without `key` (as if the YAML never had it). */
function without<T extends object, K extends keyof T>(value: T, key: K): Omit<T, K> {
  return Object.fromEntries(Object.entries(value).filter(([k]) => k !== key)) as Omit<T, K>;
}

const summarise = (from: Contract, to: Contract) =>
  diffContracts(from, to).map(({ itemId, change, aspects }) => ({ itemId, change, aspects }));

describe("diffContracts — modified parts", () => {
  test.each<[string, Contract, string, string[]]>([
    ["AC trigger", contractWith({ ac: { ...AC, trigger: "asks" } }), AC.id, ["trigger"]],
    ["AC state", contractWith({ ac: { ...AC, state: "signed out" } }), AC.id, ["state"]],
    [
      "AC condition",
      contractWith({ ac: { ...AC, condition: "no account" } }),
      AC.id,
      ["condition"],
    ],
    ["AC feature", contractWith({ ac: { ...AC, feature: "SSO" } }), AC.id, ["feature"]],
    ["AC response", contractWith({ ac: { ...AC, response: "send it" } }), AC.id, ["response"]],
    ["AC pattern", contractWith({ ac: { ...AC, pattern: "state" } }), AC.id, ["pattern"]],
    ["AC messages", contractWith({ ac: { ...AC, messages: ["MSG-001"] } }), AC.id, ["messages"]],
    [
      "AC provenance",
      contractWith({ ac: { ...AC, provenance: "confirmed" } }),
      AC.id,
      ["provenance"],
    ],
    ["Field name", contractWith({ field: { ...FIELD, name: "Mail" } }), FIELD.id, ["name"]],
    ["Field type", contractWith({ field: { ...FIELD, type: "text" } }), FIELD.id, ["type"]],
    [
      "Field mandatory",
      contractWith({ field: { ...FIELD, mandatory: false } }),
      FIELD.id,
      ["mandatory"],
    ],
    [
      "Field limits",
      contractWith({ field: { ...FIELD, limits: { maxLength: 100 } } }),
      FIELD.id,
      ["limits"],
    ],
    ["Field format", contractWith({ field: { ...FIELD, format: "lower" } }), FIELD.id, ["format"]],
    ["Field default", contractWith({ field: { ...FIELD, default: 1 } }), FIELD.id, ["default"]],
    ["Message kind", contractWith({ error: { ...ERROR, kind: "notice" } }), ERROR.id, ["kind"]],
    ["Message text", contractWith({ error: { ...ERROR, text: "No such" } }), ERROR.id, ["text"]],
    ["Message to", contractWith({ email: { ...EMAIL, to: "admin" } }), EMAIL.id, ["to"]],
    ["Message cc", contractWith({ email: { ...EMAIL, cc: "admin" } }), EMAIL.id, ["cc"]],
    [
      "Message subject",
      contractWith({ email: { ...EMAIL, subject: "Go" } }),
      EMAIL.id,
      ["subject"],
    ],
    ["Message body", contractWith({ email: { ...EMAIL, body: "Tap" } }), EMAIL.id, ["body"]],
    [
      "Message provenance",
      contractWith({ email: { ...EMAIL, provenance: "ai-inferred" } }),
      EMAIL.id,
      ["provenance"],
    ],
    ["SUP kind", contractWith({ support: { ...SUPPORT, kind: "image" } }), SUPPORT.id, ["kind"]],
    ["SUP title", contractWith({ support: { ...SUPPORT, title: "UI" } }), SUPPORT.id, ["title"]],
    ["SUP ref", contractWith({ support: { ...SUPPORT, ref: "https://b" } }), SUPPORT.id, ["ref"]],
    [
      "SUP version",
      contractWith({ support: { ...SUPPORT, version: "2" } }),
      SUPPORT.id,
      ["version"],
    ],
    ["SUP note", contractWith({ support: { ...SUPPORT, note: "old" } }), SUPPORT.id, ["note"]],
    [
      "OQ question",
      contractWith({ question: { ...QUESTION, question: "How long, exactly?" } }),
      QUESTION.id,
      ["question"],
    ],
    [
      "OQ kind",
      contractWith({ question: { ...QUESTION, kind: "missing-document" } }),
      QUESTION.id,
      ["kind"],
    ],
    [
      "OQ relatesTo",
      contractWith({ question: { ...QUESTION, relatesTo: ["REQ-001"] } }),
      QUESTION.id,
      ["relatesTo"],
    ],
    [
      "OQ raisedBy",
      contractWith({ question: { ...QUESTION, raisedBy: "DEV" } }),
      QUESTION.id,
      ["raisedBy"],
    ],
    [
      "OQ resolvedBy",
      contractWith({ question: { ...QUESTION, resolvedBy: "DEC-20261129-aaaa" } }),
      QUESTION.id,
      ["resolvedBy"],
    ],
    [
      "Requirement kind",
      contractWith({ requirement: { kind: "constraint" } }),
      "REQ-001",
      ["kind"],
    ],
    ["Requirement title", contractWith({ requirement: { title: "Reset" } }), "REQ-001", ["title"]],
    [
      "Requirement story",
      contractWith({ requirement: { story: { who: "an admin" } } }),
      "REQ-001",
      ["story"],
    ],
    [
      "Requirement priority",
      contractWith({ requirement: { priority: "P2" } }),
      "REQ-001",
      ["priority"],
    ],
    [
      "Requirement independentTest",
      contractWith({ requirement: { independentTest: "Reset only" } }),
      "REQ-001",
      ["independentTest"],
    ],
    [
      "Requirement provenance",
      contractWith({ requirement: { provenance: "confirmed" } }),
      "REQ-001",
      ["provenance"],
    ],
    [
      "feature title",
      contractWith({ feature: { ...base.feature, title: "Alpha 2" } }),
      "feature",
      ["title"],
    ],
    [
      "feature summary",
      contractWith({ feature: { ...base.feature, summary: "Other" } }),
      "feature",
      ["summary"],
    ],
  ])("%s → one modified entry naming that part", (_name, to, itemId, aspects) => {
    // Act
    const result = summarise(base, to);

    // Assert
    expect(result).toEqual([{ itemId, change: "modified", aspects }]);
  });

  test("names several changed parts in the fixed EARS order, not in key order", () => {
    // Arrange
    const to = contractWith({ ac: { ...AC, response: "send it", state: "out", trigger: "t" } });

    // Act
    const result = summarise(base, to);

    // Assert
    expect(result).toEqual([
      // EARS sentence order: Where <feature>, While <state>, When <trigger>, … shall <response>.
      { itemId: AC.id, change: "modified", aspects: ["state", "trigger", "response"] },
    ]);
  });

  test("keeps the item kind and the values before and after, for the classifier", () => {
    // Arrange
    const to = contractWith({ ac: { ...AC, provenance: "confirmed" } });

    // Act
    const [entry] = diffContracts(base, to);

    // Assert
    expect(entry?.kind).toBe("acceptanceCriterion");
    expect(entry?.before?.["provenance"]).toBe("stated");
    expect(entry?.after?.["provenance"]).toBe("confirmed");
  });

  test("a part that becomes absent is a modified part", () => {
    // Arrange
    const rest = without({ ...EMAIL, cc: "admin" }, "cc");
    const from = contractWith({ email: { ...EMAIL, cc: "admin" } });

    // Act
    const result = summarise(from, contractWith({ email: rest }));

    // Assert
    expect(result).toEqual([{ itemId: EMAIL.id, change: "modified", aspects: ["cc"] }]);
  });
});

describe("diffContracts — edits that are not differences", () => {
  const acWithoutMessages = without(AC, "messages");
  const requirementWithoutFields = without(REQUIREMENT, "fields");
  const questionWithoutRelates = without(QUESTION, "relatesTo");

  test.each<[string, Contract, Contract]>([
    ["trailing whitespace", base, contractWith({ ac: { ...AC, response: "send MSG-001  \n" } })],
    [
      "CRLF line endings",
      contractWith({ email: { ...EMAIL, body: "a\nb" } }),
      contractWith({ email: { ...EMAIL, body: "a\r\nb" } }),
    ],
    [
      "NFD instead of NFC",
      contractWith({ error: { ...ERROR, text: "Đã hủy" } }),
      contractWith({ error: { ...ERROR, text: "Đã hủy".normalize("NFD") } }),
    ],
    [
      "AC messages [] vs absent",
      contractWith({ ac: { ...AC, messages: [] } }),
      contractWith({ ac: acWithoutMessages }),
    ],
    [
      "Requirement fields [] vs absent",
      contractWith({ requirement: { fields: [] } }),
      { ...base, requirements: [requirementWithoutFields] },
    ],
    [
      "OQ relatesTo [] vs absent",
      contractWith({ question: { ...QUESTION, relatesTo: [] } }),
      contractWith({ question: questionWithoutRelates }),
    ],
    [
      "OQ resolvedBy null vs absent",
      contractWith({ question: { ...QUESTION, resolvedBy: null } }),
      base,
    ],
    ["Message list reordered", base, { ...base, messages: [ERROR, EMAIL] }],
    [
      "AC messages reordered",
      base,
      contractWith({ ac: { ...AC, messages: ["MSG-002", "MSG-001"] } }),
    ],
    [
      "OQ relatesTo reordered",
      base,
      contractWith({ question: { ...QUESTION, relatesTo: ["REQ-001.AC-01", "REQ-001"] } }),
    ],
    ["an identical copy", base, structuredClone(base)],
  ])("%s → no entry", (_name, from, to) => {
    // Act
    const result = diffContracts(from, to);

    // Assert
    expect(result).toEqual([]);
  });

  test("Requirements and ACs moved to another position are not differences", () => {
    // Arrange
    const second: Requirement = {
      ...REQUIREMENT,
      id: "REQ-002",
      fields: [],
      acceptanceCriteria: [],
    };
    const ac2: AcceptanceCriterion = { ...AC, id: "REQ-001.AC-02" };
    const from = {
      ...base,
      requirements: [{ ...REQUIREMENT, acceptanceCriteria: [AC, ac2] }, second],
    };
    const to = {
      ...base,
      requirements: [second, { ...REQUIREMENT, acceptanceCriteria: [ac2, AC] }],
    };

    // Act
    const result = diffContracts(from, to);

    // Assert
    expect(result).toEqual([]);
  });
});

describe("diffContracts — added and removed items", () => {
  test("reports added and removed items of every kind, sorted by item ID", () => {
    // Arrange
    const to: Contract = {
      ...base,
      requirements: [
        REQUIREMENT,
        { id: "REQ-002", kind: "constraint", provenance: "stated", acceptanceCriteria: [] },
      ],
      messages: [EMAIL],
      supportingMaterial: [],
      openQuestions: [QUESTION, { id: "OQ-002", kind: "question", question: "Who?" }],
    };

    // Act
    const result = summarise(base, to);

    // Assert
    expect(result).toEqual([
      { itemId: "MSG-002", change: "removed", aspects: [] },
      { itemId: "OQ-002", change: "added", aspects: [] },
      { itemId: "REQ-002", change: "added", aspects: [] },
      { itemId: "SUP-001", change: "removed", aspects: [] },
    ]);
  });

  test("an added AC or Field is its own entry and leaves its Requirement unchanged", () => {
    // Arrange
    const to = contractWith({
      requirement: {
        fields: [FIELD, { id: "REQ-001.FLD-02", name: "Code", type: "text", provenance: "stated" }],
        acceptanceCriteria: [
          AC,
          { id: "REQ-001.AC-02", pattern: "ubiquitous", response: "log", provenance: "stated" },
        ],
      },
    });

    // Act
    const result = summarise(base, to);

    // Assert
    expect(result).toEqual([
      { itemId: "REQ-001.AC-02", change: "added", aspects: [] },
      { itemId: "REQ-001.FLD-02", change: "added", aspects: [] },
    ]);
  });

  test("removing a Requirement removes its ACs and Fields too, each as its own entry", () => {
    // Arrange
    const to = { ...base, requirements: [] };

    // Act
    const result = summarise(base, to);

    // Assert
    expect(result.map((entry) => `${entry.itemId} ${entry.change}`)).toEqual([
      "REQ-001 removed",
      "REQ-001.AC-01 removed",
      "REQ-001.FLD-01 removed",
    ]);
  });

  test("sorts REQ-010 after REQ-002 and the feature entry after every item", () => {
    // Arrange
    const req = (id: string): Requirement => ({
      id,
      kind: "constraint",
      provenance: "stated",
      acceptanceCriteria: [],
    });
    const to = {
      ...contractWith({ feature: { ...base.feature, title: "B" } }),
      requirements: [REQUIREMENT, req("REQ-010"), req("REQ-002")],
    };

    // Act
    const result = summarise(base, to).map((entry) => entry.itemId);

    // Assert
    expect(result).toEqual(["REQ-002", "REQ-010", "feature"]);
  });
});
