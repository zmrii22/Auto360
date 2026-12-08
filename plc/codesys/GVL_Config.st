(* =====================================================================
   AutoLine 360 - OLF-4 - controller constants
   STATUS: NOT COMPILER VERIFIED. PLC_RUNTIME_VALIDATION=NOT_VERIFIED.
   Mirrors: CONTROL_PARAMS, SETPOINTS and layout constants in
            packages/contracts/src/config.ts and layout.ts
   ===================================================================== *)
{attribute 'qualified_only'}
VAR_GLOBAL CONSTANT
    tScanCycle            : TIME := T#20MS;   (* must equal the cyclic task interval *)
    diScanMs              : DINT := 20;

    (* geometry: 7 station groups x 4 heads *)
    iHeads                : INT := 4;
    iGroups               : INT := 7;
    G_INFEED              : INT := 0;
    G_TARE_IN             : INT := 1;
    G_FILL                : INT := 2;
    G_CAP                 : INT := 3;
    G_TARE_OUT            : INT := 4;
    G_VISION              : INT := 5;
    G_DISCHARGE           : INT := 6;

    (* PackML acting-state times *)
    tResettingMin         : TIME := T#500MS;
    tResettingTimeout     : TIME := T#5S;
    tStarting             : TIME := T#600MS;
    tUnholding            : TIME := T#300MS;
    tAborting             : TIME := T#300MS;
    tClearing             : TIME := T#300MS;
    tSuspendResume        : TIME := T#1S;

    (* machine cycle and station supervision *)
    tIndexTimeout         : TIME := T#1500MS;
    tSettle               : TIME := T#200MS;
    tNozzleTimeout        : TIME := T#800MS;
    tCapperTimeout        : TIME := T#800MS;
    tDoseTimeoutMargin    : TIME := T#500MS;
    tDoseMinBusy          : TIME := T#60MS;
    rPumpNominalFlow      : REAL := 160.0;    (* mL/s, machine data *)
    tCapSpin              : TIME := T#420MS;
    tCapSample            : TIME := T#480MS;  (* spin + 60 ms *)
    tRejectPush           : TIME := T#250MS;
    diRejectConfirmMs     : DINT := 800;
    diOutfeedConfirmMs    : DINT := 1500;

    (* weight control *)
    rWcLimit              : REAL := 0.06;     (* +/- 6 % clamp *)
    rWcDeadband           : REAL := 0.003;
    usiWcSamples          : USINT := 3;
    rWcGainFine           : REAL := 0.5;
    rWcGainCoarse         : REAL := 1.0;
    uiConsecutiveRejectLimit : UINT := 4;

    (* load cells and tank *)
    rLoadCellMinG         : REAL := -5.0;
    rLoadCellMaxG         : REAL := 1000.0;
    rEmptyCellMaxG        : REAL := 5.0;
    rTankInletOpenPct     : REAL := 40.0;
    rTankInletClosePct    : REAL := 80.0;

    (* jog *)
    tJogPusher            : TIME := T#300MS;
    tJogPusherReturn      : TIME := T#900MS;

    (* setpoint limits (validated range; changes need a reason at the SCADA layer) *)
    uiCycleRateMin        : UINT := 10;
    uiCycleRateMax        : UINT := 45;
    rFillTrimMin          : REAL := -2.0;
    rFillTrimMax          : REAL := 2.0;
    udiBatchTargetMax     : UDINT := 20000;
END_VAR

(* ---------------------------------------------------------------------
   Separate GVL object: GVL_Setpoints (accepted operator setpoints)
   --------------------------------------------------------------------- *)
{attribute 'qualified_only'}
VAR_GLOBAL PERSISTENT   (* object name: GVL_Setpoints *)
    (* accepted setpoints *)
    uiCycleRateLimit      : UINT := 40;      (* cycles/min, one cycle = 4 bottles *)
    rFillTrimPct          : REAL := 0.0;
    xWeightControl        : BOOL := TRUE;
END_VAR
