import { dialogueActionsForNode, dialogueMomentName, type DialogueAction, type DialogueNode, type DialogueRecord, type FaceMood, type UnitRoster, type Workspace } from "./model";
import { escapeHtml, inputField, checkboxField, textAreaField, localeExtraInput, selectField, actionButton, emptyOption, unitPicker, speakerNameField, performanceControls, narratorDefaultsControls, renderAdvancedSectionNav, renderWorkflowFooter, renderGuidedEditorHeader, renderIssues, humanizeIdentifier } from "./fields";
import { parseDialogueTags, FACE_MOODS } from "./performance";
import { validateDialogue } from "./validation";
import type { EditorMode, RelatedEditorReturnState } from "./view";
import { setGuidedFinalStepActive, selectedItem } from "./fields";

export function renderNodeChoices(
  action: DialogueAction,
  path: string,
  record: DialogueRecord
): string {
  const options: Array<[string, string]> = [["", "End dialogue · close this conversation"]];
  for (const candidate of record.sequence.nodes) {
    const label = candidate.id === record.sequence.startNodeId
      ? "Start · " + dialogueMomentName(record.sequence, candidate)
      : dialogueMomentName(record.sequence, candidate);
    options.push([candidate.id, label]);
  }
  return selectField("Next", path, action.targetNodeId, emptyOption(options, action.targetNodeId), "Choosing Start begins again at the dialogue entry. End dialogue closes this conversation.", true);
}

export function renderDefaultContinue(node: DialogueNode, nodeIndex: number, record: DialogueRecord): string {
  const next = node.continueTargetNodeId !== undefined
    ? record.sequence.nodes.find(candidate => candidate.id === node.continueTargetNodeId)
    : record.sequence.nodes[nodeIndex + 1];
  const destination = next
    ? 'Moves to “' + dialogueMomentName(record.sequence, next) + '”.'
    : "Closes the conversation after this moment.";
  return '<div class="default-continue">' +
    '<div class="default-continue-heading"><span class="continue-mark">↳</span><span><strong>Continue button</strong><small class="help-copy">Always shown when this moment has no choices.</small></span></div>' +
    '<div class="form-grid two guided-fields">' +
    inputField("Button text", "nodes." + nodeIndex + ".continueLabel", node.continueLabel || "Continue", { placeholder: "Continue" }) +
    '<div class="continue-destination"><span class="field-label">When pressed</span><span>' + escapeHtml(destination) + '</span></div>' +
    '</div></div>';
}

export function renderActionCard(
  action: DialogueAction,
  nodeIndex: number,
  actionIndex: number,
  record: DialogueRecord
): string {
  const path = "nodes." + nodeIndex + ".actions." + actionIndex;
  const decision = action.decision;
  return '<div class="action-card">' +
    '<div class="action-card-top"><span class="choice-index">' + String(actionIndex + 1).padStart(2, "0") + '</span><span>Choice label and destination</span>' +
    actionButton("remove-action", "×", "icon-button danger", ' data-node-index="' + nodeIndex + '" data-index="' + actionIndex + '" aria-label="Remove choice" title="Remove choice"') +
    '</div>' +
    '<div class="form-grid two">' +
    inputField("Button label", path + ".label", action.label, { placeholder: actionIndex === 0 ? "Continue" : "Choose…" }) +
    renderNodeChoices(action, path + ".targetNodeId", record) +
    '</div>' +
    (decision
      ? '<div class="decision-box"><div class="decision-heading"><span class="decision-icon">↳</span><strong>Save a one-time decision</strong>' +
        actionButton("toggle-decision", "Remove result", "text-button", ' data-node-index="' + nodeIndex + '" data-index="' + actionIndex + '" aria-label="Remove saved decision"') +
        '</div><div class="form-grid two">' +
    inputField("Decision ID", path + ".decision.id", decision.id, { placeholder: "decision-id" }) +
    inputField("Decision name", path + ".decision.label", decision.label, { placeholder: "Decision name" }) +
        inputField("Outcome ID", path + ".decision.outcomeId", decision.outcomeId, { placeholder: "pay-now" }) +
        inputField("Outcome name", path + ".decision.outcomeLabel", decision.outcomeLabel, { placeholder: "Pay now" }) +
        '</div><p class="field-hint help-copy">The game records this result once for the run. Another choice in the same dialogue can use the same decision ID with a different outcome.</p></div>'
      : actionButton("toggle-decision", "＋ Save a named result", "text-button", ' data-node-index="' + nodeIndex + '" data-index="' + actionIndex + '"')) +
    '</div>';
}

export function renderSegment(
  node: DialogueNode,
  segmentIndex: number,
  nodeIndex: number,
  locales?: Record<string, Record<string, string>>
): string {
  const segment = node.segments[segmentIndex];
  const options: Array<[string, string]> = [["", "Narration"]];
  if (node.speakers.length === 1) {
    options.push([node.speakers[0].id, node.speakers[0].displayName || "Speaker"]);
  } else if (node.speakers.length === 2) {
    options.push([node.speakers[0].id, node.speakers[0].displayName || "Left speaker"]);
    options.push([node.speakers[1].id, node.speakers[1].displayName || "Right speaker"]);
    options.push([
      node.speakers[0].id + "," + node.speakers[1].id,
      (node.speakers[0].displayName || "Left") + " + " + (node.speakers[1].displayName || "Right") + " · unison"
    ]);
  }
  return '<div class="segment-row">' +
    '<div class="segment-row-heading"><span>' + String(segmentIndex + 1).padStart(2, "0") + '</span>' +
    actionButton("remove-segment", "Remove line", "text-button danger-text", ' data-node-index="' + nodeIndex + '" data-index="' + segmentIndex + '" aria-label="Remove text segment"') +
    '</div>' +
    '<div class="form-grid two segment-fields">' +
    selectField("Who speaks?", "nodes." + nodeIndex + ".segments." + segmentIndex + ".speakerIds", segment.speakerIds.join(","), options, "Select both speakers for a shared or interrupted line.", true) +
    textAreaField("Line", "nodes." + nodeIndex + ".segments." + segmentIndex + ".text", segment.text, "", 3) +
    '</div>' +
    localeExtraInput(locales, "nodes." + nodeIndex + ".segments." + segmentIndex + ".text") +
    '<details class="performance-details"><summary>Performance · speed, face, animation</summary>' +
    performanceControls("nodes." + nodeIndex + ".segments." + segmentIndex, segment,
      { speed: true, face: true, anim: true, idle: true }) +
    '<p class="field-hint help-copy">Tags work mid-line too: <code>[face=Cute]</code>, ' +
    '<code>[anim=Win]</code>, <code>[idleanim=IdleVariant1]</code>, <code>[speed=fast]</code>, ' +
    '<code>[speed=45]</code> or <code>[animspeed=0.8]</code>. They are removed from the spoken text by the game.</p>' +
    '</details></div>';
}

export function renderDialogueNodeEditor(
  record: DialogueRecord,
  node: DialogueNode,
  nodeIndex: number,
  roster: UnitRoster,
  step: number,
  workspace: Workspace
): string {
  if (step === -1) {
    return [0, 1, 2, 3, 4].map(sectionStep => renderDialogueNodeEditor(record, node, nodeIndex, roster, sectionStep, workspace)).join("");
  }

  const speakerMarkup = node.speakers.map((speaker, speakerIndex) => {
    const prefix = "nodes." + nodeIndex + ".speakers." + speakerIndex;
    return '<div class="speaker-row">' +
      '<div class="speaker-row-heading"><span class="speaker-side ' + speaker.side + '">' + (speaker.side === "left" ? "L" : "R") + '</span><strong>' + (speaker.side === "left" ? "Left speaker" : "Right speaker") + '</strong>' +
      actionButton("remove-speaker", "Remove", "text-button danger-text", ' data-node-index="' + nodeIndex + '" data-index="' + speakerIndex + '" aria-label="Remove speaker"') +
      '</div>' +
      '<div class="form-grid two speaker-fields">' +
      unitPicker("Character", prefix + ".unitId", speaker.unitId, roster, "Choose by character name; the UnitCatalog ID is stored for the game.") +
      speakerNameField("Display name", prefix + ".displayName", speaker.displayName, speaker.unitId, roster) +
      selectField("Portrait side", prefix + ".side", speaker.side, [["left", "Left"], ["right", "Right"]], "", true) +
      selectField("Mood", prefix + ".mood", speaker.mood, FACE_MOODS.map(mood => [mood, mood] as [string, string]), "", true) +
      '</div>' +
      '<details class="performance-details"><summary>Narrator defaults · speed, face, idle</summary>' +
      narratorDefaultsControls(prefix, speaker) +
      '<p class="field-hint help-copy">These defaults persist when you switch narrators and return. ' +
      'Individual lines and inline tags can override them.</p>' +
      '</details></div>';
  }).join("");

  const actions = node.actions.length
    ? node.actions.map((action, actionIndex) => renderActionCard(action, nodeIndex, actionIndex, record)).join("")
    : renderDefaultContinue(node, nodeIndex, record);

  if (step === 0) {
    return '<div class="form-block" id="dialogue-sequence">' +
      '<div class="section-heading"><div><h2>Set up this conversation</h2></div></div>' +
      '<div class="form-grid two">' +
      inputField("Dialogue ID (system managed)", "sequenceId", record.sequence.sequenceId, { readOnly: true, hint: "Generated automatically; cannot be changed." }) +
      checkboxField("Hidden from player list", "hidden", record.hidden === true, "Published but omitted from dialogue selection.") +
      selectField("Dialogue opens at", "startNodeId", record.sequence.startNodeId, record.sequence.nodes.map(candidate => [candidate.id, candidate.id === record.sequence.startNodeId ? "Start · " + dialogueMomentName(record.sequence, candidate) : dialogueMomentName(record.sequence, candidate)] as [string, string]), "Playback begins here. Start is a role, not a reserved node ID.", true) +
      selectField("Gameplay", "pauseMode", record.sequence.pauseMode, [["pause", "Pause while dialogue plays"], ["continue", "Continue during dialogue"]]) +
      inputField("Default text speed", "defaultCharactersPerSecond", record.sequence.defaultCharactersPerSecond, { type: "number", min: 1, max: 200, hint: "Characters per second." }) +
      '</div></div>' +
      '<div class="form-block" id="dialogue-moment">' +
      '<div class="section-heading"><div><h2>Moment settings</h2></div></div>' +
      '<div class="form-grid three">' +
      inputField("Node ID", "nodes." + nodeIndex + ".id", node.id, { placeholder: "start" })
        .replace('data-bind="nodes.' + nodeIndex + '.id"', 'data-bind="nodes.' + nodeIndex + '.id" data-rerender="true"') +
      inputField("Moment name (optional)", "nodes." + nodeIndex + ".editorLabel", node.editorLabel ?? "", { placeholder: dialogueMomentName(record.sequence, node) }) +
      inputField("In-game headline", "nodes." + nodeIndex + ".headline", node.headline, { placeholder: "Shown above the dialogue text" }) +
      selectField("Text speed", "nodes." + nodeIndex + ".textSpeed", node.textSpeed, [["default", "Default"], ["fast", "Fast"], ["slow", "Slow"]], "Uses the sequence speed above.") +
      '</div></div>';
  }

  if (step === 1) {
    return '<div class="form-block" id="dialogue-speakers">' +
      '<div class="section-heading"><div><h2>Choose who appears</h2><p class="help-copy">Portraits are rendered by the game from the selected unit and mood.</p></div>' +
      (node.speakers.length < 2 ? actionButton("add-speaker", "＋ Add speaker", "button button-small", ' data-node-index="' + nodeIndex + '"') : '<span class="field-hint">Both portrait slots are in use.</span>') +
      '</div>' +
      (speakerMarkup || '<div class="soft-empty">No character portraits. This node will use narration layout.</div>') +
      '</div>';
  }

  if (step === 2) {
    return '<div class="form-block" id="dialogue-lines">' +
      '<div class="section-heading"><div><h2>Write the lines</h2><p class="help-copy">Each line appears on its own and advances with a Continue button. Keep lines with the same narrator in one moment; start a new moment when a different character speaks. Named choices belong on the last line of a moment.</p></div>' +
      actionButton("add-segment", "＋ Add line", "button button-small", ' data-node-index="' + nodeIndex + '"') +
      '</div>' +
      (node.segments.length ? node.segments.map((_, index) => renderSegment(node, index, nodeIndex, record.locales)).join("") : '<div class="soft-empty">Add a line to start this node.</div>') +
      '</div>';
  }

  if (step === 3) {
    return '<div class="form-block" id="dialogue-choices">' +
      '<div class="section-heading"><div><h2>Continue or branch</h2><p class="help-copy">Every moment has a Continue button. Add choices to replace it; choosing End dialogue closes the conversation.</p></div>' +
      actionButton("add-action", node.actions.length ? "＋ Add another choice" : "＋ Replace Continue with choices", "button button-small", ' data-node-index="' + nodeIndex + '"') +
      '</div>' + actions +
      '</div>';
  }

  return '<div class="form-block preview-step" id="dialogue-preview">' + renderDialoguePreview(record, workspace, roster) + '</div>';
}

export function avatarMarkup(
  unitId: string,
  side: "left" | "right",
  roster: UnitRoster,
  mood: string
): string {
  const unit = roster.units.find(candidate => candidate.id === unitId);
  const portrait = unit?.portraitCaptures?.[mood as FaceMood] || unit?.portrait;
  return '<div class="game-avatar avatar-' + side + '" aria-hidden="true">' +
    '<img class="game-avatar-frame-back" src="./game-preview/shopframeback.png" alt="">' +
    '<span class="game-avatar-mask">' + (portrait
      ? '<img class="game-avatar-portrait" src="' + escapeHtml(portrait) + '" alt="">'
      : '<span class="game-avatar-empty"></span>') + '</span>' +
    '<img class="game-avatar-frame-front" src="./game-preview/shopframefront.png" alt="">' +
    '</div>';
}

export function renderDialogueMap(activeNodeId: string, addAction = "guided-add-node"): string {
  return '<section class="guided-moment-map" aria-label="Dialogue map">' +
    '<div class="moment-map-heading"><span>Dialogue map</span><div class="moment-map-tools">' +
    '<span class="graph-plug-key" data-dialogue-graph-connect-status role="status" aria-live="polite"><i aria-hidden="true"></i><span data-dialogue-graph-connect-message>Drag or tap plugs to connect</span></span>' +
    actionButton("dialogue-graph-arrange", "↙ Compact", "graph-layout-button", ' aria-label="Compact layout" title="Compact layout"') +
    '<div class="graph-zoom-tools" aria-label="Map zoom controls">' +
    actionButton("dialogue-graph-zoom-out", "−", "graph-zoom-button", ' aria-label="Zoom out" title="Zoom out"') +
    actionButton("dialogue-graph-zoom-reset", "100%", "graph-zoom-button graph-zoom-reset", ' aria-label="Reset zoom" title="Reset zoom"') +
    actionButton("dialogue-graph-zoom-in", "+", "graph-zoom-button", ' aria-label="Zoom in" title="Zoom in"') +
    '</div>' + actionButton(addAction, "＋ Add moment", "text-button guided-add-moment") + '</div></div>' +
    '<div class="dialogue-node-graph" data-dialogue-node-graph data-active-node-id="' + escapeHtml(activeNodeId) + '" role="application" aria-label="Interactive dialogue node graph"></div>' +
    '<p class="dialogue-graph-hint help-copy">Drag a plug to connect, or tap a route plug then its destination. Drag empty space to pan.</p>' +
    '</section>';
}

export function renderDialoguePreview(
  record: DialogueRecord,
  workspace: Workspace,
  roster: UnitRoster
): string {
  const current = record.sequence.nodes.find(node => node.id === workspace.activeNodeId) ??
    record.sequence.nodes.find(node => node.id === record.sequence.startNodeId) ??
    record.sequence.nodes[0];
  if (!current) {
    return '<aside class="preview-panel" id="live-preview"><div class="preview-panel-head"><span class="eyebrow">DIALOGUE PREVIEW</span></div><div class="preview-empty">Add a node to see the dialogue preview.</div></aside>';
  }
  const speakers = current.speakers;
  const left = speakers.find(speaker => speaker.side === "left");
  const right = speakers.find(speaker => speaker.side === "right");
  const visibleLeft = left?.unitId ? left : undefined;
  const visibleRight = right?.unitId ? right : undefined;
  const layout = visibleLeft && visibleRight ? "two" : visibleLeft ? "left" : visibleRight ? "right" : "none";
  // One authored segment is one presented line. The game shows them one at a time,
  // with an implicit Continue between them and the authored choices on the last line.
  const segments = current.segments.length ? current.segments : [{ speakerIds: [], text: "" }];
  const lineIndex = Math.max(0, Math.min(segments.length - 1, workspace.previewLineIndex ?? 0));
  const segment = segments[lineIndex];
  const firstSpeakerNames = (segment.speakerIds ?? [])
    .map(id => speakers.find(speaker => speaker.id === id)?.displayName || id)
    .filter(Boolean);
  const headline = current.headline || [...new Set(firstSpeakerNames)].join(" & ");
  const parsed = parseDialogueTags(segment.text ?? "");
  const body = parsed.clean.trim();
  const hasNextLine = lineIndex < segments.length - 1;
  const actions = hasNextLine
    ? [{ label: "Continue", targetNodeId: "", nextLine: true }]
    : dialogueActionsForNode(record.sequence, current).map(action => ({ ...action, nextLine: false }));
  const missingPortrait = [visibleLeft, visibleRight]
    .filter((speaker): speaker is NonNullable<typeof speaker> => Boolean(speaker))
    .some(speaker => {
      const unit = roster.units.find(candidate => candidate.id === speaker.unitId);
      return !unit?.portraitCaptures?.[speaker.mood as FaceMood] && !unit?.portrait;
    });
  const caption = missingPortrait
    ? "No captured portrait is registered for this character yet. Import a UnitAvatar portrait PNG into the roster to show it here."
    : "Panel geometry, fonts, parchment, and choice buttons use current game assets.";
  const lineCounter = segments.length > 1
    ? ' <span class="preview-line-count">Line ' + (lineIndex + 1) + ' of ' + segments.length + '</span>'
    : "";
  return '<aside class="preview-panel" id="live-preview">' +
    '<div class="preview-panel-head"><div><span class="eyebrow">DIALOGUE PREVIEW</span><strong>' + escapeHtml(dialogueMomentName(record.sequence, current)) + '</strong>' + lineCounter + '</div><button type="button" class="text-button" data-action="preview-reset">↺ Start over</button></div>' +
    '<div class="game-preview-scroll"><div class="game-screen" data-layout="' + layout + '">' +
    '<div class="game-dimmer"></div>' +
    '<section class="game-dialogue-panel" data-layout="' + layout + '">' +
    '<div class="game-panel-content">' +
    (visibleLeft ? avatarMarkup(visibleLeft.unitId, "left", roster, visibleLeft.mood) : "") +
    (visibleRight ? avatarMarkup(visibleRight.unitId, "right", roster, visibleRight.mood) : "") +
    '<h3 class="game-headline">' + escapeHtml(headline) + '</h3>' +
    '<p class="game-body">' + escapeHtml(body || " ") + '</p>' +
    '<div class="game-actions">' + actions.map(action =>
      '<button type="button" class="' + ((action.label || "Continue").length > 16 ? 'is-long-label' : '') + '"' +
      (action.nextLine
        ? ' data-action="preview-next-line"'
        : ' data-action="preview-choice" data-target="' + escapeHtml(action.targetNodeId) + '"') + '>' +
      escapeHtml(action.label || "Continue") +
      '</button>'
    ).join("") + '</div>' +
    '</div></section></div></div>' +
    '<p class="preview-note help-copy">' + escapeHtml(caption) +
    ' Each line appears on its own: Continue advances to the next line, and named choices stay on the last line of the moment.' +
    ' The dimmed background represents the current game scene, which Unity supplies at runtime.</p>' +
    '</aside>';
}

export function renderDialogueEditor(
  record: DialogueRecord,
  workspace: Workspace,
  roster: UnitRoster,
  activeStep: number,
  mode: EditorMode,
  returnState?: RelatedEditorReturnState,
  helpVisible = false
): string {
  if (mode === "guided") return renderGuidedDialogueEditor(record, workspace, roster, activeStep, returnState, helpVisible);

  const nodeIndex = Math.max(0, record.sequence.nodes.findIndex(node => node.id === workspace.activeNodeId));
  const node = record.sequence.nodes[nodeIndex];
  const startNode = record.sequence.nodes.find(candidate => candidate.id === record.sequence.startNodeId);
  const displayTitle = startNode ? dialogueMomentName(record.sequence, startNode) : humanizeIdentifier(record.sequence.sequenceId) || "Dialogue";
  const issues = validateDialogue(record);
  const sections = [
    { id: "dialogue-sequence", label: "Sequence" }, { id: "dialogue-moment", label: "Moment" },
    { id: "dialogue-speakers", label: "Speakers" }, { id: "dialogue-lines", label: "Lines" },
    { id: "dialogue-choices", label: "Choices" }, { id: "dialogue-preview", label: "Preview" }
  ];
  return '<main class="workspace-main">' +
    '<div class="workspace-heading">' +
    '<div><h1>' + escapeHtml(displayTitle) + '</h1><p class="help-copy">Edit every field for this moment directly, or switch to Guided flow for focused writing.</p></div>' +
    '<div class="heading-status ' + (issues.some(issue => issue.level === "error") ? "has-errors" : "is-ready") + '">' + actionButton("open-guided-editor", "✦ Guided flow", "button button-mode-guided") + (issues.some(issue => issue.level === "error") ? '<span></span>Needs attention' : "") + '</div>' +
    '</div>' +
    renderDialogueMap(node?.id ?? "", "add-node") +
    (node ? renderAdvancedSectionNav(sections) + '<section class="advanced-editor-content" aria-label="Advanced dialogue fields">' +
      renderDialogueNodeEditor(record, node, nodeIndex, roster, -1, workspace) +
      '<div class="review-validation">' + renderIssues(issues) + '</div></section>' : '<div class="soft-empty">Choose or add a moment to edit its fields.</div>') +
    '</main>';
}

export function renderGuidedDialogueEditor(
  record: DialogueRecord,
  workspace: Workspace,
  roster: UnitRoster,
  activeStep: number,
  returnState?: RelatedEditorReturnState,
  helpVisible = false
): string {
  const steps = ["Speaker", "Lines", "Choices", "Preview"];
  const step = Math.max(0, Math.min(steps.length - 1, activeStep));
  setGuidedFinalStepActive(step === steps.length - 1);
  const nodeIndex = Math.max(0, record.sequence.nodes.findIndex(node => node.id === workspace.activeNodeId));
  const node = record.sequence.nodes[nodeIndex];
  const isStartNode = node?.id === record.sequence.startNodeId;
  const startNode = record.sequence.nodes.find(candidate => candidate.id === record.sequence.startNodeId);
  const displayTitle = startNode ? dialogueMomentName(record.sequence, startNode) : humanizeIdentifier(record.sequence.sequenceId) || "Dialogue";
  const issues = validateDialogue(record);
  let screen = "";

  if (node && step === 0) {
    const speaker = node.speakers[0];
    const speakerPath = "nodes." + nodeIndex + ".speakers.0.unitId";
    const speakerFields = speaker
      ? '<div class="guided-speaker-fields">' +
        unitPicker("Character", speakerPath, speaker.unitId, roster, "Choose by character name.") +
        speakerNameField("Display name", "nodes." + nodeIndex + ".speakers.0.displayName", speaker.displayName, speaker.unitId, roster) +
        '<details class="guided-speaker-options"' + (isStartNode ? " open" : "") + '><summary>Speaker options</summary>' +
        selectField("Portrait side", "nodes." + nodeIndex + ".speakers.0.side", speaker.side, [["left", "Left"], ["right", "Right"]], "") +
        narratorDefaultsControls("nodes." + nodeIndex + ".speakers.0", speaker) +
        '</details>' +
        '</div>'
      : "";
    screen = '<div class="guided-intro help-copy"><p>Pick the character who speaks in this moment, or leave this as narration. When a different character takes over, add a new moment.</p></div>' +
      (speaker
        ? speakerFields.replace('data-bind="' + speakerPath + '"', 'data-bind="' + speakerPath + '" data-guided-autofocus') +
          (node.speakers.length > 1 ? '<p class="guided-note help-copy">A second speaker is already set up. Edit multiple speakers in the full editor.</p>' : "")
        : '<div class="guided-empty"><p class="help-copy">No character portrait is needed for this moment.</p>' + actionButton("add-speaker", "＋ Add a speaker", "button button-outline", ' data-node-index="' + nodeIndex + '"') + '</div>') +
      '<details class="guided-moment-name"><summary>Moment name (optional)</summary>' +
      inputField("Moment name", "nodes." + nodeIndex + ".editorLabel", node.editorLabel ?? "", {
        placeholder: dialogueMomentName(record.sequence, node),
        hint: "Leave empty to use the automatic Moment 1, Moment 2, and so on."
      }) + '</details>';
  } else if (node && step === 1) {
    const lines = node.segments.map((segment, index) => {
      const speakerNames = (segment.speakerIds ?? [])
        .map(id => node.speakers.find(speaker => speaker.id === id)?.displayName || id)
        .filter(Boolean);
      const speakerLabel = [...new Set(speakerNames)].join(" & ") || node.headline || "Narration";
      return '<div class="guided-line"><div class="guided-item-heading"><span>Line ' + (index + 1) + ' · ' + escapeHtml(speakerLabel) + '</span>' +
        (index > 0 ? actionButton("remove-segment", "Remove", "text-button danger-text", ' data-node-index="' + nodeIndex + '" data-index="' + index + '" aria-label="Remove line"') : "") +
        '</div>' + textAreaField("What should the player read?", "nodes." + nodeIndex + ".segments." + index + ".text", segment.text, "", 3) +
        '<details class="performance-details"><summary>Performance for this line</summary>' +
        performanceControls("nodes." + nodeIndex + ".segments." + index, segment,
          { speed: true, face: true, anim: true, idle: true }) +
        '<p class="field-hint help-copy">For mid-line timing use tags: [face=Cute], [anim=Win], [idleanim=Idle], [speed=fast], [animspeed=0.8].</p>' +
        '</details></div>';
    }).join("");
    screen = '<div class="guided-intro help-copy"><p>Each line appears on its own with a Continue button between lines. Keep lines by the same narrator here; make a new moment when the speaker changes.</p>' +
      '<p>Place inline performance tags inside a line:</p>' +
      '<ul class="guided-tag-list">' +
      '<li><code>[anim=NAME]</code></li><li><code>[idleanim=NAME]</code></li><li><code>[face=NAME]</code></li>' +
      '<li><code>[speed=N|PRESET]</code></li><li><code>[animspeed=N]</code></li></ul></div>' +
      (lines || '<div class="guided-empty"><p class="help-copy">Add a line to start.</p></div>') +
      actionButton("add-segment", "＋ Add another line", "text-button guided-add", ' data-node-index="' + nodeIndex + '"');
  } else if (node && step === 2) {
    const choices = node.actions.map((action, index) => {
      const path = "nodes." + nodeIndex + ".actions." + index;
      return '<div class="guided-choice"><div class="guided-item-heading"><span>Choice ' + (index + 1) + '</span>' +
        actionButton("remove-action", "Remove", "text-button danger-text", ' data-node-index="' + nodeIndex + '" data-index="' + index + '" aria-label="Remove choice"') +
        '</div><div class="form-grid two guided-fields">' +
        inputField("Button text", path + ".label", action.label, { placeholder: "Continue" }) +
        renderNodeChoices(action, path + ".targetNodeId", record) +
        '</div></div>';
    }).join("");
    screen = '<div class="guided-intro help-copy"><p>Every moment keeps a Continue button. Add choices when the player should pick a branch.</p></div>' +
      (choices || renderDefaultContinue(node, nodeIndex, record)) +
      actionButton("add-action", node.actions.length ? "＋ Add another choice" : "＋ Replace Continue with choices", "text-button guided-add", ' data-node-index="' + nodeIndex + '"');
  } else if (node && step === 3) {
    screen = '<div class="guided-intro help-copy"><p>Continue steps through each line; named choices appear after the last line. Try each choice to check where the conversation goes.</p></div>' +
      renderDialoguePreview(record, workspace, roster) +
      '<div class="review-validation">' + renderIssues(issues) + '</div>' +
      '<div class="guided-end-actions">' +
      actionButton("guided-add-node", "＋ New moment for a different speaker", "button button-outline") +
      '</div>';
  } else {
    screen = '<div class="guided-empty"><p class="help-copy">Add a moment to start the conversation.</p>' + actionButton("guided-add-node", "＋ Add a moment", "button button-outline") + '</div>';
  }

  return '<main class="workspace-main guided-editor' + ([0, 1, 2].includes(step) ? ' is-writing' : '') + '">' +
    renderGuidedEditorHeader("Dialogue", displayTitle, returnState, helpVisible) +
    '<section class="guided-step-screen" aria-labelledby="workflow-screen-title">' +
    '<div class="guided-step-heading"><span>Moment ' + String(nodeIndex + 1) + ' of ' + record.sequence.nodes.length + (isStartNode ? ' · Start node' : '') + '</span><h1 id="workflow-screen-title">' + steps[step] + '</h1>' +
    (record.sequence.nodes.length > 1
      ? '<div class="guided-moment-nav">' +
        actionButton("select-node", "← Previous moment", "text-button", record.sequence.nodes[nodeIndex - 1] ? ' data-node-id="' + escapeHtml(record.sequence.nodes[nodeIndex - 1].id) + '"' : " disabled") +
        actionButton("select-node", "Next moment →", "text-button", record.sequence.nodes[nodeIndex + 1] ? ' data-node-id="' + escapeHtml(record.sequence.nodes[nodeIndex + 1].id) + '"' : " disabled") +
        '</div>'
      : "") + '</div>' +
    screen +
    '</section>' +
    '<p class="guided-keyboard-hint help-copy">Enter continues · Shift+Enter adds a line break</p>' +
    renderWorkflowFooter(steps, step, "Ready to export", [
      !!node?.speakers.length || !!node?.headline.trim(),
      !!node?.segments.some(segment => segment.text.trim().length > 0),
      !!node?.actions.length || !!node?.continueLabel?.trim(),
      false
    ]) +
    '<section class="guided-map-context" aria-label="Dialogue map overview"' + (step < 3 ? " inert" : "") + '>' +
    renderDialogueMap(node?.id ?? "") +
    '<p class="guided-map-context-note">' +
    actionButton("open-full-editor", "Rearrange moments in Advanced editor", "text-button") +
    '</p></section>' +
    '</main>';
}

export function renderLivePreview(workspace: Workspace, roster: UnitRoster): string {
  const item = selectedItem(workspace);
  if (!item) return "";
  return "sequence" in item ? renderDialoguePreview(item, workspace, roster) : "";
}
