# Publishing the `click.croft.mii.*` lexicons

The schemas are ready (see [Readiness](#readiness)); publishing them has not been done. DNS and
the repository holding the schemas belong to the maintainer; this file lists what to do. Reference: the AT Protocol lexicon resolution
guidance, <https://atproto.com/specs/lexicon#lexicon-publication-and-resolution>.

Lexicons: `click.croft.mii.defs`, `click.croft.mii.character`, `click.croft.mii.current`
(JSON in `lexicons/click/croft/mii/`). `com.atproto.repo.strongRef` is a public lexicon
fetched with `lex install` and is not ours to publish.

1. **Choose the publishing account.** A repo (DID) that will hold `com.atproto.lexicon.schema`
   records. Its DID is what the DNS record below points at.
2. **Create the DNS record.** The authority for `click.croft.mii.character` is the NSID
   without its last segment, reversed: `mii.croft.click`. Add a TXT record
   `_lexicon.mii.croft.click` with the value `did=did:plc:<publishing account>`. Confirm the
   name against the spec linked above before creating it; it was not tested here.
3. **Publish the schema records.** For each JSON file, write a `com.atproto.lexicon.schema`
   record whose `rkey` is the NSID and whose body is the lexicon JSON with
   `"$type": "com.atproto.lexicon.schema"`.
4. **Verify resolution** with `lex install click.croft.mii.character` from an empty directory;
   the resulting CID goes in that package's `lexicons.json`.
5. **Test writes only in Atmosphere in a Box** (see CONTRIBUTING.md); the sandbox does not
   resolve the public `_lexicon` record, so tests use the local JSON files.

## Readiness

Checked on 2026-12-22:

- **The records match the schemas.** `src/tests/lexicon.test.ts` validates `toRecord` output
  against the generated schema for every field at its minimum and at its maximum, for both
  generations, and for 500 random Miis each; values out of range are rejected. Reading a record
  back (`fromRecord`) validates it too.
- **The generated code is in sync.** `lex build --lexicons lexicons --out <empty dir>` produced
  exactly the files in `src/lexicons`.
- **They work on a PDS** (Atmosphere in a Box, one PDS, a throwaway account): the three
  documents were accepted as `com.atproto.lexicon.schema` records with `validate: true` (the
  PDS checks that shape), then removed. `publish`, `list`, `get` (an exact round trip), `update`,
  `setCurrent`/`getCurrent` and `remove` (which also clears the current pointer) all worked on
  a Wii and a Wii U Mii.

Left for the maintainer: steps 1, 2 and 4 above, and step 3 on the real publishing account.
Until the `_lexicon` record exists, writes use `validate: false`, as the helpers already do.
