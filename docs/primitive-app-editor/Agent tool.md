# Agent Tool

roadmap Agent Tool仕様のSSOT。

```yaml
authority:
  scope: "roadmap Agent Tool specification SSOT"
  implemented_by: "tooling.roadmap-agent (./roadmap.yaml)"
  rules:
    - "Tool command / validation / lifecycle are defined only by this document"
    - "README.md defines Tool First development policy and must not redefine Tool behavior"
    - "roadmap.yaml defines Tool implementation bundle / dependency / progress and must not redefine Tool behavior"
    - "roadmap.yaml diagnostics write contract is defined only by GUI Debug Tool.md"
```

## roadmap Tool

```yaml
tool:
  name: "roadmap"
  version: "1.0"

  authority:
    roadmap: "./roadmap.yaml"
    specification_references: "selected_bundle.reference"

  rules:
    - "roadmap.yaml is the progress authority"
    - "Each selected bundle reference in roadmap.yaml is the specification input authority"
    - "App Editer.md remains the Architecture / Authority / Boundary SSOT"
    - "Detail SSOTs supplement and must not redefine App Editer.md authority"
    - "Agent must not infer or add specification sources that are absent from selected_bundle.reference"
    - "Implementation-role references define selected bundle implementation scope"
    - "Boundary-role references constrain implementation and never add implementation scope"
    - "Agent must not modify roadmap.yaml directly"
    - "Roadmap progress mutation (section[].bundle[] status / evidence / remaining) must be performed only by roadmap.complete"
    - "Progress mutation means recording an implementation result into status / evidence / remaining and is performed only by roadmap.complete"
    - "A design_change PR is a design definition change, not a progress mutation. It rests on an individual Owner decision or, for a fix or operability improvement within the existing contracts, on the standing Owner policy of Issue #399 (README.md GUI Verification Cycle owner_decision_boundary): it may rewrite the contract / verification wording of an existing bundle remaining and add new bundles (status: not started / evidence: [] / remaining: []), and must not change status / evidence / depends_on of existing bundles (README.md GUI Verification Cycle)"
    - "deferral is an optional bundle key {issue, reason, resume_condition} (all non-empty strings, no other key) recording an Owner decision to postpone an unimplemented bundle. It is not a status: status / evidence / remaining / reference / depends_on of the bundle stay as they are, and the bundle stays unimplemented"
    - "deferral is set and removed only by an Owner-approved design_change PR that names the Owner decision; roadmap.next / roadmap.complete never write it. A malformed deferral, or a deferral on an implemented bundle, is an invalid roadmap"
    - "A deferred bundle is never selected by roadmap.next and cannot be recorded by roadmap.complete until its deferral is removed"
    - "deferral applies only to the bundle that carries it: it does not satisfy a depends_on and is not inherited, so a bundle depending on a deferred bundle stays a non-selectable candidate (blocked, not deferred)"
    - "Agent must not use the design_change exception to record implementation results or to alter progress; the exception requires an Owner decision, the standing Owner policy for changes within the existing contracts (README.md GUI Verification Cycle owner_decision_boundary) or an Issue resolution under the same Tool First design-change flow, and is scoped to the PR that states 設計変更. A deviation from the existing specification, a change of Authority / Boundary / semantics / functional scope, or a point the specification cannot decide requires an individual Owner decision"
    - "roadmap.yaml diagnostics records are generated and their observation fields (last_seen / occurrences / artifacts of an open record) updated only by GUI Debug Tool; an existing record's state / resolution.bundle_ids are changed only by a design_change PR with the approval defined by ./GUI Debug Tool.md §12 State; neither is selection nor validation input of roadmap.next / roadmap.complete"
    - "roadmap.complete must preserve roadmap.yaml content outside the target bundle status / evidence / remaining, including diagnostics and bundle extension keys"
    - "depends_on is defined only by roadmap.yaml"
    - "implemented bundles must never be selected again"
    - "partial bundles remain selectable unless deferred"
    - "A bundle is selectable only when all depends_on bundles are implemented"

  commands:

    next:
      description: >
        Resolve the next executable roadmap bundle and construct
        the implementation prompt for the agent.

      input:
        type: object
        properties: {}
        additional_properties: false

      sequence:
        - id: load_roadmap
          action: "read_yaml"
          source: "./roadmap.yaml"

        - id: collect_candidates
          action: "filter"
          condition:
            status:
              not_equals: "implemented"

        - id: exclude_deferred
          action: "filter"
          condition:
            deferral:
              exists: false

        - id: resolve_dependencies
          action: "filter"
          condition:
            depends_on:
              all_status: "implemented"

        - id: select_bundle
          action: "select_first"
          order:
            - "section order"
            - "bundle order"

        - id: specifications
          action: "map"
          collection_from: "selected_bundle.reference"
          preserve_order: true
          item:
            action: "read_markdown_sections"
            source_from: "item.source"
            role_from: "item.role"
            sections_from: "item.sections"
            preserve_source: true
            preserve_role: true

        - id: validate_specification_set
          action: "detect_reference_conflict"
          input_from: "specifications"
          on_conflict:
            status: "blocked"
            stop_condition: "A reference conflict prevents a deterministic implementation decision."
            output:
              message: "Referenced specifications conflict; implementation was not started."

        - id: implementation_specifications
          action: "filter"
          collection_from: "specifications"
          condition:
            role:
              equals: "implementation"

        - id: boundary_constraints
          action: "filter"
          collection_from: "specifications"
          condition:
            role:
              equals: "boundary"

        - id: render_prompt
          action: "template"
          template: |
            Implement the following roadmap bundle.

            ## Bundle
            id: {{ bundle.id }}
            title: {{ bundle.title }}
            status: {{ bundle.status }}

            ## Dependencies
            {{ bundle.depends_on }}

            ## Current Evidence
            {{ bundle.evidence }}

            ## Remaining Work
            {{ bundle.remaining }}

            ## Implementation Specification
            {{#each implementation_specifications}}
            ### {{ source }}
            {{ content }}

            {{/each}}

            ## Boundary Constraints
            {{#each boundary_constraints}}
            ### {{ source }}
            {{ content }}

            {{/each}}

            ## Execution Rules
            - Implement only the selected bundle's implementation specifications.
            - Treat boundary references as constraints, not additional implementation scope.
            - Do not implement adjacent UI / Resolver / Runtime work merely because a boundary reference mentions it.
            - Keep all implementation consistent with supplied boundary constraints.
            - Preserve the Authority / Detail SSOT boundary identified by each source.
            - Do not infer requirements from specification files not supplied here.
            - If implementation or boundary references conflict, stop without implementing and report the conflict.
            - Do not modify roadmap.yaml directly.
            - Do not redefine depends_on.
            - Preserve existing implementation outside this bundle.
            - Verify the implementation before reporting completion.
            - When work is finished, call roadmap.complete.
            - Use status "implemented" only when the bundle is complete and verified.
            - Use status "partial" when work remains.
            - Record concrete evidence.
            - Record remaining work when status is "partial".

            ## Bundle / Integration Rules
            - Bundle = minimum implementation unit. A bundle is not a permanently isolated, immutable product.
            - A later bundle can be the consumer that validates an earlier producer bundle through real usage.
            - When the selected bundle consumes an earlier implemented producer bundle, making that producer-consumer integration actually work is part of the selected bundle implementation.
            - If the selected consumer exposes missing behavior, an invalid contract, an integration defect, or an insufficient API, tool behavior, resolver, or registry in an earlier implemented producer, fix that producer as a required integration fix. Do not treat an earlier bundle as immutable merely because its status is `implemented`.
            - Allowed PR scope = selected bundle + required integration fixes. A required integration fix is limited to what is necessary to make the selected bundle work; it is not an unrelated refactor, adjacent feature implementation, or speculative cleanup.
            - Close the producer fix and selected consumer implementation in the same PR. Do not stop with only the producer fixed and the consumer disconnected, or use a consumer-only workaround that leaves the producer defect unresolved.
            - Do not complete an isolated small-grain implementation while required producer-consumer integration, actual consumer wiring, required integration fixes, or verification remains unresolved.
            - Future consumers do not need to be pre-validated. If a defect can only be exposed by a future consumer, address it when implementing that consumer bundle.
            - Required integration fixes do not expand boundary references into implementation scope. Boundary references remain constraints only, and unrelated UI / Resolver / Runtime work remains prohibited.
            - Preserve existing implementation and Authority / Detail SSOT semantics except for the minimum required integration fixes.

            ## Completion / Summary Rules
            - Include required integration fixes in the selected bundle's verification, evidence, and final summary.
            - If an earlier producer bundle was modified as a required integration fix, report the producer bundle or affected implementation, the defect or missing behavior exposed by the selected consumer bundle, why the fix was required for the selected bundle, and verification proving that producer and consumer now work together.
            - If no earlier producer required an integration fix, report that briefly.
            - Record a required integration fix as evidence for the selected bundle. Do not change the earlier producer bundle's status because of that fix.

      output:
        type: object
        required:
          - id
          - prompt
          - specifications

        properties:
          id:
            type: string

          prompt:
            type: string

          bundle:
            type: object
            properties:
              id:
                type: string
              title:
                type: string
              status:
                enum:
                  - "not started"
                  - "partial"
              depends_on:
                type: array
                items:
                  type: string
              reference:
                type: array
                items:
                  type: object
                  required:
                    - source
                    - role
                    - sections
                  properties:
                    source:
                      type: string
                    role:
                      type: string
                      enum:
                        - "implementation"
                        - "boundary"
                    sections:
                      type: array
                      items:
                        type: string

          specifications:
            type: array
            items:
              type: object
              required:
                - source
                - role
                - content
              properties:
                source:
                  type: string
                role:
                  type: string
                  enum:
                    - "implementation"
                    - "boundary"
                sections:
                  type: array
                  items:
                    type: string
                content:
                  type: string

      no_candidate:
        condition: "Every bundle is implemented"
        status: "completed"
        output:
          message: "All executable roadmap bundles are implemented."

      deferred:
        condition: "Every unimplemented bundle is deferred (at least one)"
        status: "deferred"
        output:
          message: >
            No executable roadmap bundle remains, but deferred bundles
            are still unimplemented.
          deferred: "list of {id, status, issue, reason, resume_condition} in section order, then bundle order"

      blocked:
        condition: "An unimplemented bundle that is not deferred exists, but none of them is selectable"
        status: "blocked"
        output:
          message: >
            Unimplemented roadmap bundles exist, but none currently
            satisfy their dependencies.


    complete:
      description: >
        Validate and persist progress for one roadmap bundle.

      input:
        type: object

        required:
          - id
          - status
          - evidence
          - remaining

        additional_properties: false

        properties:

          id:
            type: string
            description: "Bundle id defined in roadmap.yaml"

          status:
            type: string
            enum:
              - "partial"
              - "implemented"

          evidence:
            type: array
            items:
              type: string
            description: >
              Concrete implementation and verification evidence.
              Prefer files, tests, commands, behavior, or commit references.

          remaining:
            type: array
            items:
              type: string
            description: >
              Explicit unfinished work.
              Must be empty when status is implemented.

      validation:

        - rule: "bundle_exists"
          field: "id"

        - rule: "current_status_is_not_implemented"

        - rule: "bundle_is_not_deferred"

        - rule: "depends_on_unchanged"

        - rule: "dependencies_are_implemented"

        - rule: "evidence_not_empty"

        - rule: "implemented_requires_empty_remaining"
          when:
            status: "implemented"

        - rule: "partial_requires_non_empty_remaining"
          when:
            status: "partial"

        - rule: "status_transition"
          allowed:
            "not started":
              - "partial"
              - "implemented"

            "partial":
              - "partial"
              - "implemented"

            "implemented":
              - "implemented"

      sequence:

        - id: load_roadmap
          action: "read_yaml"
          source: "./roadmap.yaml"

        - id: resolve_bundle
          action: "find_bundle"
          key: "id"

        - id: validate
          action: "validate_input"

        - id: update_status
          action: "set"
          target: "bundle.status"
          value_from: "input.status"

        - id: update_evidence
          action: "set"
          target: "bundle.evidence"
          value_from: "input.evidence"

        - id: update_remaining
          action: "set"
          target: "bundle.remaining"
          value_from: "input.remaining"

        - id: save
          action: "atomic_write_yaml"
          target: "./roadmap.yaml"

      output:
        type: object

        required:
          - id
          - status
          - next_action

        properties:

          id:
            type: string

          status:
            enum:
              - "partial"
              - "implemented"

          next_action:
            enum:
              - "restart"
              - "completed"
              - "deferred"
              - "blocked"

          message:
            type: string


  lifecycle:

    startup:
      - "call roadmap.next"
      - "receive generated prompt"
      - "execute implementation"

    completion:
      - "call roadmap.complete"
      - "persist progress"
      - "exit"

    next_run:
      - "call roadmap.next again"
```
