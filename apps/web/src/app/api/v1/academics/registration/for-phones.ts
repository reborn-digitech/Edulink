import { exitsForPhones, registrationViewSchema, type RegistrationView } from "@edulink/contracts";

/** A registration as the doors answer it: the exits an older phone does not know in a field of their own. */
export const registrationForPhones = (view: RegistrationView) => registrationViewSchema.parse({ ...view, ...exitsForPhones(view.exitPoints) });
