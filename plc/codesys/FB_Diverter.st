(* =====================================================================
   AutoLine 360 - FB_Diverter
   STATUS: NOT COMPILER VERIFIED. PLC_RUNTIME_VALIDATION=NOT_VERIFIED.
   Mirrors: packages/controller/src/diverter.ts

   Single-acting pneumatic pusher with home and extended feedback.
   Steps: HOME -> EXTENDING -> HOLD -> RETRACTING -> HOME, with a feedback
   timeout on each stroke that latches ERROR (raises ALM-007 in PRG_Main).
   ERROR is left only by xReset with the cylinder physically home.
   ===================================================================== *)

{attribute 'qualified_only'}
{attribute 'strict'}
TYPE E_DiverterStep :
(
    DIV_HOME       := 0,
    DIV_EXTENDING  := 1,
    DIV_HOLD       := 2,
    DIV_RETRACTING := 3,
    DIV_ERROR      := 4
) USINT;
END_TYPE

FUNCTION_BLOCK FB_Diverter
VAR_INPUT
    xFire        : BOOL;     (* one-scan request from tracker or manual jog *)
    xEnable      : BOOL;     (* FALSE in FAULT or with low air *)
    xHomeFb      : BOOL;
    xExtendedFb  : BOOL;
    xAirOk       : BOOL;
    tHold        : TIME := T#320MS;
    xReset       : BOOL;     (* machine RESET accepted *)
END_VAR
VAR_OUTPUT
    xCmdExtend   : BOOL;
    xReady       : BOOL;     (* HOME and able to fire *)
    xError       : BOOL;
    xErrorRaised : BOOL;     (* one-scan pulse when ERROR is entered *)
    xErrorOnExtend : BOOL;   (* TRUE: extended feedback missing; FALSE: home feedback missing *)
END_VAR
VAR
    eStep        : E_DiverterStep := E_DiverterStep.DIV_HOME;
    tStep        : TIME;
    tHoldActive  : TIME;
END_VAR

xErrorRaised := FALSE;

IF xReset AND eStep = E_DiverterStep.DIV_ERROR AND xHomeFb THEN
    eStep := E_DiverterStep.DIV_HOME;
    tStep := T#0MS;
END_IF;

IF NOT xEnable AND eStep <> E_DiverterStep.DIV_ERROR THEN
    (* Safe default output; supervise passively. *)
    xCmdExtend := FALSE;
    IF xHomeFb THEN
        eStep := E_DiverterStep.DIV_HOME;
    ELSE
        eStep := E_DiverterStep.DIV_RETRACTING;
    END_IF;
    tStep := T#0MS;
ELSE
    tStep := tStep + GVL_Config.tScanCycle;
    CASE eStep OF
        E_DiverterStep.DIV_HOME:
            xCmdExtend := FALSE;
            IF xFire AND xHomeFb AND xAirOk THEN
                eStep := E_DiverterStep.DIV_EXTENDING;
                tHoldActive := tHold;
                tStep := T#0MS;
                xCmdExtend := TRUE;
            END_IF;

        E_DiverterStep.DIV_EXTENDING:
            xCmdExtend := TRUE;
            IF xExtendedFb THEN
                eStep := E_DiverterStep.DIV_HOLD;
                tStep := T#0MS;
            ELSIF tStep >= GVL_Config.tDiverterFbTimeout THEN
                eStep := E_DiverterStep.DIV_ERROR;
                xErrorOnExtend := TRUE;
                xErrorRaised := TRUE;
                xCmdExtend := FALSE;
                tStep := T#0MS;
            END_IF;

        E_DiverterStep.DIV_HOLD:
            xCmdExtend := TRUE;
            IF tStep >= tHoldActive THEN
                eStep := E_DiverterStep.DIV_RETRACTING;
                tStep := T#0MS;
                xCmdExtend := FALSE;
            END_IF;

        E_DiverterStep.DIV_RETRACTING:
            xCmdExtend := FALSE;
            IF xHomeFb THEN
                eStep := E_DiverterStep.DIV_HOME;
                tStep := T#0MS;
            ELSIF tStep >= GVL_Config.tDiverterFbTimeout THEN
                eStep := E_DiverterStep.DIV_ERROR;
                xErrorOnExtend := FALSE;
                xErrorRaised := TRUE;
                tStep := T#0MS;
            END_IF;

        E_DiverterStep.DIV_ERROR:
            xCmdExtend := FALSE;
    END_CASE;
END_IF;

xReady := eStep = E_DiverterStep.DIV_HOME;
xError := eStep = E_DiverterStep.DIV_ERROR;
END_FUNCTION_BLOCK
