(* =====================================================================
   AutoLine 360 - OLF-4 - FB_PackMLState
   STATUS: NOT COMPILER VERIFIED. PLC_RUNTIME_VALIDATION=NOT_VERIFIED.
   Mirrors: VirtualController.applyCommand() (state part), react(),
            runStateMachine() in packages/controller/src/controller.ts

   PackML base state model (ISA-TR88.00.02) without SUSPENDING/UNSUSPENDING.
   Commands arrive already checked by PRG_Main for session, batch, alarms
   and permissives; this block enforces only the state preconditions.
   Abort and hold requests come from FB_AlarmManager and act in any
   applicable state. Acting states (...ING) finish by themselves.
   ===================================================================== *)
FUNCTION_BLOCK FB_PackMLState
VAR_INPUT
    xStart          : BOOL;
    xStop           : BOOL;
    xHold           : BOOL;
    xUnhold         : BOOL;
    xReset          : BOOL;
    xClear          : BOOL;
    xAbortReq       : BOOL;   (* an ABORT alarm was raised this scan *)
    xHoldReq        : BOOL;   (* a HOLD alarm was raised this scan *)
    xHomed          : BOOL;   (* index in position, beam + capper up, pushers home *)
    xPermissivesOk  : BOOL;   (* e-stop, doors, air, servo, pumps, vision *)
    xStartCheckOk   : BOOL;   (* permissives, tank above low-low, session active *)
    xStepWait       : BOOL;   (* cycle step = WAIT *)
    xStepAtRest     : BOOL;   (* cycle step = WAIT or SETTLE *)
    xTargetCovered  : BOOL;   (* good + pending good >= target *)
    xMachineEmpty   : BOOL;   (* register and pending lists empty *)
    xSuspendCond    : BOOL;   (* tank low-low, no caps, outfeed full, or starved *)
END_VAR
VAR_OUTPUT
    eState          : E_PackMLState := E_PackMLState.STOPPED;
    tInState        : TIME;
    xEntered        : BOOL;   (* one-scan pulse on every state change *)
    xCmdAccepted    : BOOL;   (* last command pulse was valid for the state *)
    xResetCheckFailed : BOOL; (* pulse: raise ALM-022 *)
    xStartCheckFailed : BOOL; (* pulse: raise ALM-022 *)
    xEnteredAborting  : BOOL; (* pulse: PRG_Main resets stations, sets line clearance *)
END_VAR
VAR
    eNext           : E_PackMLState;
    tSuspendClear   : TIME;
END_VAR

eNext := eState;
xCmdAccepted := FALSE;
xResetCheckFailed := FALSE;
xStartCheckFailed := FALSE;
xEnteredAborting := FALSE;

(* ---------------- operator commands ---------------- *)
IF xStop AND eState <> E_PackMLState.STOPPED AND eState <> E_PackMLState.STOPPING
   AND eState <> E_PackMLState.ABORTING AND eState <> E_PackMLState.ABORTED AND eState <> E_PackMLState.CLEARING THEN
    eNext := E_PackMLState.STOPPING; xCmdAccepted := TRUE;
ELSIF xStart AND eState = E_PackMLState.IDLE THEN
    eNext := E_PackMLState.STARTING; xCmdAccepted := TRUE;
ELSIF xHold AND (eState = E_PackMLState.EXECUTE OR eState = E_PackMLState.UNHOLDING) THEN
    eNext := E_PackMLState.HOLDING; xCmdAccepted := TRUE;
ELSIF xHold AND eState = E_PackMLState.SUSPENDED THEN
    eNext := E_PackMLState.HELD; xCmdAccepted := TRUE;
ELSIF xUnhold AND eState = E_PackMLState.HELD THEN
    eNext := E_PackMLState.UNHOLDING; xCmdAccepted := TRUE;
ELSIF xReset AND (eState = E_PackMLState.STOPPED OR eState = E_PackMLState.COMPLETE) THEN
    eNext := E_PackMLState.RESETTING; xCmdAccepted := TRUE;
ELSIF xClear AND eState = E_PackMLState.ABORTED THEN
    eNext := E_PackMLState.CLEARING; xCmdAccepted := TRUE;
END_IF;

(* ---------------- alarm reactions ----------------
   In STOPPED the machine is already at rest: an abort alarm blocks RESET
   (in PRG_Main) but does not abort. *)
IF xAbortReq AND eState <> E_PackMLState.ABORTING AND eState <> E_PackMLState.ABORTED AND eState <> E_PackMLState.STOPPED THEN
    eNext := E_PackMLState.ABORTING;
ELSIF xHoldReq THEN
    IF eNext = E_PackMLState.EXECUTE OR eNext = E_PackMLState.UNHOLDING OR eNext = E_PackMLState.COMPLETING THEN
        eNext := E_PackMLState.HOLDING;
    ELSIF eNext = E_PackMLState.SUSPENDED OR eNext = E_PackMLState.STARTING THEN
        eNext := E_PackMLState.HELD;
    END_IF;
END_IF;

(* ---------------- state logic (only when no transition is pending) ---------------- *)
IF eNext = eState THEN
    CASE eState OF
        E_PackMLState.RESETTING:
            IF tInState >= GVL_Config.tResettingMin AND xHomed AND xPermissivesOk THEN
                eNext := E_PackMLState.IDLE;
            ELSIF tInState >= GVL_Config.tResettingTimeout THEN
                xResetCheckFailed := TRUE;
                eNext := E_PackMLState.STOPPED;
            END_IF;

        E_PackMLState.STARTING:
            IF NOT xStartCheckOk THEN
                xStartCheckFailed := TRUE;
                eNext := E_PackMLState.STOPPED;
            ELSIF tInState >= GVL_Config.tStarting THEN
                eNext := E_PackMLState.EXECUTE;
            END_IF;

        E_PackMLState.EXECUTE:
            IF xStepWait THEN
                IF xTargetCovered THEN
                    eNext := E_PackMLState.COMPLETING;
                ELSIF xSuspendCond THEN
                    tSuspendClear := T#0MS;
                    eNext := E_PackMLState.SUSPENDED;
                END_IF;
            END_IF;

        E_PackMLState.SUSPENDED:
            IF xSuspendCond THEN
                tSuspendClear := T#0MS;
            ELSE
                tSuspendClear := tSuspendClear + GVL_Config.tScanCycle;
                IF tSuspendClear >= GVL_Config.tSuspendResume THEN
                    eNext := E_PackMLState.EXECUTE;
                END_IF;
            END_IF;

        E_PackMLState.HOLDING:
            IF xStepAtRest THEN eNext := E_PackMLState.HELD; END_IF;

        E_PackMLState.UNHOLDING:
            IF tInState >= GVL_Config.tUnholding THEN eNext := E_PackMLState.EXECUTE; END_IF;

        E_PackMLState.COMPLETING:
            IF xStepWait AND xMachineEmpty THEN eNext := E_PackMLState.COMPLETE; END_IF;

        E_PackMLState.STOPPING:
            IF xStepAtRest THEN eNext := E_PackMLState.STOPPED; END_IF;

        E_PackMLState.ABORTING:
            IF tInState >= GVL_Config.tAborting THEN eNext := E_PackMLState.ABORTED; END_IF;

        E_PackMLState.CLEARING:
            IF tInState >= GVL_Config.tClearing THEN eNext := E_PackMLState.STOPPED; END_IF;
    ELSE
        ; (* STOPPED, IDLE, HELD, COMPLETE, ABORTED wait for a command *)
    END_CASE;
END_IF;

xEntered := eNext <> eState;
IF xEntered THEN
    xEnteredAborting := eNext = E_PackMLState.ABORTING;
    eState := eNext;
    tInState := T#0MS;
ELSE
    tInState := tInState + GVL_Config.tScanCycle;
END_IF;
END_FUNCTION_BLOCK
