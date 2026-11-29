# nodes — 1Panel mutation shapes

> panel v2.5.1 · shapes digest `sha256:b7855a2b06a0b2c241446881730baf3f9d1a376ab6309983820e7ab2a7c8a4ca`
> Gate and other modules: [mutations.md](mutations.md) — read that before writing.

`*` required · `enum=[...]` only accepted values · **cascade** destroys something else
as a side effect and must be decided by the user, never defaulted.

## changeBind

### `POST /api/v2/core/licenses/bind/free`

**NOT IN THE SPEC for this version.** Declared by `reservedMutations` but absent, so
it is not callable here (most likely XPack/Pro only). Do not attempt it and do not
guess a body.
