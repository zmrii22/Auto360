(* =====================================================================
   AutoLine 360 - FB_MachineSequence
   STATUS: NOT COMPILER VERIFIED. PLC_RUNTIME_VALIDATION=NOT_VERIFIED.
   Educational simulation logic. NOT a safety controller. Do not connect
   to real equipment.
   Mirrors: VirtualController.sequence() in
   packages/controller/src/controller.ts (verified there by unit tests and
   the 18 virtual FAT scenarios, NOT on a PLC).

   IDLE      --START edge, AUTO, permissives-->           PRECHECK
   PRECHECK  --checks stable tPrecheckMin-->              RUNNING
   PRECHECK  --STOP-->                                    IDLE
   PRECHECK  --tPrecheckTimeout-->                        FAULT (ALM-013)
   RUNNING   --STOP / batch done + runout / lane PAUSE--> STOPPING
   STOPPING  --standstill and reference 0-->              IDLE
   any       --tripping alarm present-->                  FAULT
   FAULT     --RESET edge, alarms cleared + acked-->      IDLE (never RUNNING)
   After RESET a START held through the reset is ignored: a fresh START
   edge is required (FAT-15).
   ===================================================================== *)

FUNCTION_BLOCK FB_MachineSequence
VAR_INPUT
    xStartReq        : BOOL;   (* HMI pulse OR start pushbutton *)
    xStopReq         : BOOL;
    xResetReq        : BOOL;
    eMode            : E_MachineMode;
    xPermissivesOK   : BOOL;   (* status feedback only; not a safety circuit *)
    xPrecheckOK      : BOOL;   (* drive ready, no drive fault, air, diverters home, guard, E-stop *)
    xTripping        : BOOL;   (* FB_AlarmManager.xTripping *)
    xResetAllowed    : BOOL;   (* FB_AlarmManager.xResetAllowed AND diverters home if in error *)
    xBatchComplete   : BOOL;   (* confirmed count >= target, target > 0 *)
    xLanePause       : BOOL;   (* rule PAUSE and a lane bin full *)
    xAtStandstill    : BOOL;
    rSpeedRef        : REAL;   (* drive reference written last scan *)
END_VAR
VAR_OUTPUT
    eState           : E_MachineState := E_MachineState.ST_IDLE;
    xResetAccepted   : BOOL;   (* one-scan pulse *)
    xPrecheckTimeout : BOOL;   (* one-scan pulse -> ALM-013 event *)
    xStartIgnored    : BOOL;   (* one-scan pulse: START edge refused *)
    tInState         : TIME;
    tUptime          : TIME;
    tDowntime        : TIME;
END_VAR
VAR
    rtStart          : R_TRIG;
    rtReset          : R_TRIG;
    tonPrecheckOk    : TON;
    tPrecheckElapsed : TIME;
    tRunout          : TIME;
    xStartBlocked    : BOOL;   (* swallow START held through a reset *)
    ePrev            : E_MachineState := E_MachineState.ST_IDLE;
END_VAR

rtStart(CLK := xStartReq AND NOT xStartBlocked);
rtReset(CLK := xResetReq);
IF NOT xStartReq THEN
    xStartBlocked := FALSE;
END_IF;

xResetAccepted := FALSE;
xPrecheckTimeout := FALSE;
xStartIgnored := FALSE;

(* Fault trip from any state. *)
IF eState <> E_MachineState.ST_FAULT AND xTripping THEN
    eState := E_MachineState.ST_FAULT;
END_IF;

CASE eState OF
    E_MachineState.ST_IDLE:
        IF rtStart.Q THEN
            IF eMode = E_MachineMode.MODE_AUTO AND xPermissivesOK THEN
                eState := E_MachineState.ST_PRECHECK;
                tPrecheckElapsed := T#0MS;
            ELSE
                xStartIgnored := TRUE;
            END_IF;
        END_IF;

    E_MachineState.ST_PRECHECK:
        tPrecheckElapsed := tPrecheckElapsed + GVL_Config.tScanCycle;
        tonPrecheckOk(IN := xPrecheckOK, PT := GVL_Config.tPrecheckMin);
        IF xStopReq THEN
            eState := E_MachineState.ST_IDLE;
        ELSIF tonPrecheckOk.Q THEN
            eState := E_MachineState.ST_RUNNING;
            tRunout := T#0MS;
        ELSIF tPrecheckElapsed >= GVL_Config.tPrecheckTimeout THEN
            xPrecheckTimeout := TRUE;    (* PRG_Main raises ALM-013, which trips next scan *)
            eState := E_MachineState.ST_FAULT;
        END_IF;

    E_MachineState.ST_RUNNING:
        tUptime := tUptime + GVL_Config.tScanCycle;
        IF xStopReq THEN
            eState := E_MachineState.ST_STOPPING;
        ELSIF xBatchComplete THEN
            tRunout := tRunout + GVL_Config.tScanCycle;   (* let the last product clear *)
            IF tRunout >= GVL_Config.tBatchRunout THEN
                eState := E_MachineState.ST_STOPPING;
            END_IF;
        ELSIF xLanePause THEN
            eState := E_MachineState.ST_STOPPING;
        END_IF;

    E_MachineState.ST_STOPPING:
        IF xAtStandstill AND rSpeedRef = 0.0 THEN
            eState := E_MachineState.ST_IDLE;
        END_IF;

    E_MachineState.ST_FAULT:
        tDowntime := tDowntime + GVL_Config.tScanCycle;
        IF rtReset.Q AND xResetAllowed THEN
            xResetAccepted := TRUE;
            eState := E_MachineState.ST_IDLE;     (* never directly to RUNNING *)
            xStartBlocked := xStartReq;            (* fresh START edge required *)
        END_IF;
END_CASE;

IF eState <> E_MachineState.ST_PRECHECK THEN
    tonPrecheckOk(IN := FALSE, PT := GVL_Config.tPrecheckMin);
END_IF;

IF eState <> ePrev THEN
    tInState := T#0MS;
    ePrev := eState;
ELSE
    tInState := tInState + GVL_Config.tScanCycle;
END_IF;
END_FUNCTION_BLOCK
