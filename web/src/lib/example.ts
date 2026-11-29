/** The start screen's made-up example. `masked` must be the masker's real output; example.model.test.ts checks it. */
export const EXAMPLE = {
  text: "My client Priya Raman (PAN ABCPR1234K, phone 98450 12345) hasn't sent the tax documents. Write a short, polite reminder.",
  masked: "My client [PERSON_1] (PAN [ID_NUMBER_1], phone [PHONE_1]) hasn't sent the tax documents. Write a short, polite reminder.",
};
