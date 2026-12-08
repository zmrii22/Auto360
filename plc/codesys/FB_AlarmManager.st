(* =====================================================================
   AutoLine 360 - OLF-4 - FB_AlarmManager
   STATUS: NOT COMPILER VERIFIED. PLC_RUNTIME_VALIDATION=NOT_VERIFIED.
   Mirrors: packages/controller/src/alarm-manager.ts

   ISA-18.2-style states:
     active+unacked -> active+acked -> (condition clears) -> normal
     active+unacked -> cleared+unacked (RTN unacknowledged) -> acked -> normal
   Latching alarms stay listed after RTN + ack until reset by action group
   (RESET: all; CLEAR: ABORT group; UNHOLD: HOLD group).

   Level alarms: axCond[i] is evaluated every scan.
   Event alarms: axEvent[i] raises once (no persistent condition).
   ===================================================================== *)
FUNCTION_BLOCK FB_AlarmManager
VAR_INPUT
    axCond        : ARRAY[1..22] OF BOOL;
    axEvent       : ARRAY[1..22] OF BOOL;   (* cleared by the caller after each scan *)
    xAckAll       : BOOL;
    eAckOne       : E_AlarmCode;
    xReset        : BOOL;                   (* pulse *)
    eResetAction  : E_AlarmAction;          (* NONE = every action group *)
    udiNowMs      : UDINT;
END_VAR
VAR_OUTPUT
    astInst          : ARRAY[1..22] OF ST_AlarmInstance;
    eAbortRaised     : E_AlarmCode;   (* first ABORT alarm raised this scan, else NONE *)
    eHoldRaised      : E_AlarmCode;
    xAbortPresent    : BOOL;          (* any ABORT alarm listed *)
    xAbortBlocker    : BOOL;          (* latched ABORT alarm active or unacked *)
    xHoldBlocker     : BOOL;
    xAnyBlocker      : BOOL;
    eFirstBlocker    : E_AlarmCode;
    xHighPresent     : BOOL;          (* severity HIGH or worse listed *)
    xUnackedMedium   : BOOL;          (* horn: MEDIUM or worse unacked *)
    uiAcked          : UINT;          (* number acknowledged this scan *)
END_VAR
VAR
    i      : INT;
    xRaise : BOOL;
    {attribute 'init_on_onlchange'}
    astDef : ARRAY[1..22] OF ST_AlarmDef := [
        (eSeverity := E_AlarmSeverity.CRITICAL, eAction := E_AlarmAction.ABORT,   xLatching := TRUE,  xLevel := TRUE),   (* 001 E-stop *)
        (eSeverity := E_AlarmSeverity.CRITICAL, eAction := E_AlarmAction.ABORT,   xLatching := TRUE,  xLevel := TRUE),   (* 002 door *)
        (eSeverity := E_AlarmSeverity.CRITICAL, eAction := E_AlarmAction.ABORT,   xLatching := TRUE,  xLevel := TRUE),   (* 003 servo *)
        (eSeverity := E_AlarmSeverity.HIGH,     eAction := E_AlarmAction.ABORT,   xLatching := TRUE,  xLevel := FALSE),  (* 004 index timeout *)
        (eSeverity := E_AlarmSeverity.HIGH,     eAction := E_AlarmAction.ABORT,   xLatching := TRUE,  xLevel := TRUE),   (* 005 air *)
        (eSeverity := E_AlarmSeverity.HIGH,     eAction := E_AlarmAction.ABORT,   xLatching := TRUE,  xLevel := FALSE),  (* 006 nozzle beam *)
        (eSeverity := E_AlarmSeverity.HIGH,     eAction := E_AlarmAction.ABORT,   xLatching := TRUE,  xLevel := FALSE),  (* 007 capper *)
        (eSeverity := E_AlarmSeverity.CRITICAL, eAction := E_AlarmAction.ABORT,   xLatching := TRUE,  xLevel := FALSE),  (* 008 reject not verified *)
        (eSeverity := E_AlarmSeverity.HIGH,     eAction := E_AlarmAction.ABORT,   xLatching := TRUE,  xLevel := FALSE),  (* 009 outfeed count *)
        (eSeverity := E_AlarmSeverity.HIGH,     eAction := E_AlarmAction.HOLD,    xLatching := TRUE,  xLevel := FALSE),  (* 010 consecutive rejects *)
        (eSeverity := E_AlarmSeverity.HIGH,     eAction := E_AlarmAction.HOLD,    xLatching := TRUE,  xLevel := FALSE),  (* 011 correction limit *)
        (eSeverity := E_AlarmSeverity.WARNING,  eAction := E_AlarmAction.NONE,    xLatching := FALSE, xLevel := TRUE),   (* 012 tank low *)
        (eSeverity := E_AlarmSeverity.MEDIUM,   eAction := E_AlarmAction.SUSPEND, xLatching := FALSE, xLevel := TRUE),   (* 013 tank low-low *)
        (eSeverity := E_AlarmSeverity.WARNING,  eAction := E_AlarmAction.SUSPEND, xLatching := FALSE, xLevel := TRUE),   (* 014 starved *)
        (eSeverity := E_AlarmSeverity.WARNING,  eAction := E_AlarmAction.SUSPEND, xLatching := FALSE, xLevel := TRUE),   (* 015 outfeed full *)
        (eSeverity := E_AlarmSeverity.MEDIUM,   eAction := E_AlarmAction.SUSPEND, xLatching := FALSE, xLevel := TRUE),   (* 016 caps *)
        (eSeverity := E_AlarmSeverity.HIGH,     eAction := E_AlarmAction.ABORT,   xLatching := TRUE,  xLevel := TRUE),   (* 017 load cell *)
        (eSeverity := E_AlarmSeverity.MEDIUM,   eAction := E_AlarmAction.HOLD,    xLatching := TRUE,  xLevel := TRUE),   (* 018 bottle down *)
        (eSeverity := E_AlarmSeverity.HIGH,     eAction := E_AlarmAction.ABORT,   xLatching := TRUE,  xLevel := TRUE),   (* 019 vision *)
        (eSeverity := E_AlarmSeverity.WARNING,  eAction := E_AlarmAction.NONE,    xLatching := FALSE, xLevel := FALSE),  (* 020 setting rejected *)
        (eSeverity := E_AlarmSeverity.HIGH,     eAction := E_AlarmAction.ABORT,   xLatching := TRUE,  xLevel := TRUE),   (* 021 pump *)
        (eSeverity := E_AlarmSeverity.HIGH,     eAction := E_AlarmAction.NONE,    xLatching := TRUE,  xLevel := FALSE)   (* 022 start check *)
    ];
END_VAR

eAbortRaised := E_AlarmCode.NONE;
eHoldRaised := E_AlarmCode.NONE;
uiAcked := 0;

(* 1. evaluate level conditions and event pulses *)
FOR i := 1 TO 22 DO
    xRaise := FALSE;
    IF astDef[i].xLevel THEN
        IF axCond[i] THEN
            IF NOT astInst[i].xPresent OR NOT astInst[i].xActive THEN
                xRaise := TRUE;
                astInst[i].xActive := TRUE;
            END_IF;
        ELSIF astInst[i].xActive THEN
            astInst[i].xActive := FALSE;            (* return to normal, may still be unacked *)
        END_IF;
    END_IF;
    IF axEvent[i] THEN
        xRaise := TRUE;                             (* event: listed, inactive, unacked *)
    END_IF;
    IF xRaise THEN
        IF NOT astInst[i].xPresent THEN
            astInst[i].udiOccurrences := 0;
        END_IF;
        astInst[i].xPresent := TRUE;
        astInst[i].xAcked := FALSE;
        astInst[i].udiRaisedMs := udiNowMs;
        astInst[i].udiOccurrences := astInst[i].udiOccurrences + 1;
        IF astDef[i].eAction = E_AlarmAction.ABORT AND eAbortRaised = E_AlarmCode.NONE THEN
            eAbortRaised := TO_USINT(i);
        ELSIF astDef[i].eAction = E_AlarmAction.HOLD AND eHoldRaised = E_AlarmCode.NONE THEN
            eHoldRaised := TO_USINT(i);
        END_IF;
    END_IF;
END_FOR;

(* 2. acknowledge *)
FOR i := 1 TO 22 DO
    IF astInst[i].xPresent AND NOT astInst[i].xAcked AND (xAckAll OR TO_INT(eAckOne) = i) THEN
        astInst[i].xAcked := TRUE;
        uiAcked := uiAcked + 1;
    END_IF;
END_FOR;

(* 3. reset latched alarms of the requested action group that are cleared and acked *)
IF xReset THEN
    FOR i := 1 TO 22 DO
        IF astInst[i].xPresent AND astDef[i].xLatching AND NOT astInst[i].xActive AND astInst[i].xAcked
           AND (eResetAction = E_AlarmAction.NONE OR astDef[i].eAction = eResetAction) THEN
            astInst[i].xPresent := FALSE;
        END_IF;
    END_FOR;
END_IF;

(* 4. non-latching alarms leave the list when normal and acknowledged *)
FOR i := 1 TO 22 DO
    IF astInst[i].xPresent AND NOT astDef[i].xLatching AND NOT astInst[i].xActive AND astInst[i].xAcked THEN
        astInst[i].xPresent := FALSE;
    END_IF;
END_FOR;

(* 5. summaries *)
xAbortPresent := FALSE; xAbortBlocker := FALSE; xHoldBlocker := FALSE; xAnyBlocker := FALSE;
xHighPresent := FALSE; xUnackedMedium := FALSE; eFirstBlocker := E_AlarmCode.NONE;
FOR i := 1 TO 22 DO
    IF astInst[i].xPresent THEN
        IF astDef[i].eAction = E_AlarmAction.ABORT THEN
            xAbortPresent := TRUE;
        END_IF;
        IF astDef[i].xLatching AND (astInst[i].xActive OR NOT astInst[i].xAcked) THEN
            xAnyBlocker := TRUE;
            IF eFirstBlocker = E_AlarmCode.NONE THEN
                eFirstBlocker := TO_USINT(i);
            END_IF;
            IF astDef[i].eAction = E_AlarmAction.ABORT THEN
                xAbortBlocker := TRUE;
            ELSIF astDef[i].eAction = E_AlarmAction.HOLD THEN
                xHoldBlocker := TRUE;
            END_IF;
        END_IF;
        IF astDef[i].eSeverity <= E_AlarmSeverity.HIGH THEN
            xHighPresent := TRUE;
        END_IF;
        IF NOT astInst[i].xAcked AND astDef[i].eSeverity <= E_AlarmSeverity.MEDIUM THEN
            xUnackedMedium := TRUE;
        END_IF;
    END_IF;
END_FOR;
END_FUNCTION_BLOCK
